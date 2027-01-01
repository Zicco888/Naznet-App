import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import { ShopThemeToggle } from '../common/ShopThemeToggle';
import { useShopTheme } from '../../lib/shopTheme';
import {
  ArrowLeft,
  ShoppingBag,
  Lock,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  FileText,
  X,
  ArrowRight,
  Package,
  Star,
  Users,
  User as UserIcon,
  Calendar,
  ShieldCheck,
  Wallet,
  CreditCard,
  Loader2,
  RefreshCw,
  Clock,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Receipt,
  Camera,
  Copy,
  Check,
  Building2,
  Search,
  Flame,
} from 'lucide-react';
import {
  EasyBuyProduct,
  EasyBuyApplication,
  EasyBuyLoan,
  EasyBuySettings,
  EasyBuyDurationWeeks,
  EasyBuyUnion,
  EasyBuyCartItem,
  EasyBuyReceiptData,
  getEasyBuySettings,
  getEasyBuyProductImages,
  getEasyBuyProductMainImage,
  getEasyBuyCart,
  saveEasyBuyCart,
  clearEasyBuyCart,
  clearLegacyEasyBuyInventoryCache,
  calculateEasyBuyPlan,
  getDurationsByStar,
  getMaxDurationForProduct,
  getUserLoanLimit,
  computeUserEasyBuyLimitUsage,
  validateUserRemainingLoanAmount,
  getProductStarBadge,
} from '../../utils/easyBuyStorage';
import {
  getUserStars,
  syncUserStars,
  STAR_LEVEL_BY_RATING,
  StarTier,
} from '../../utils/starLogic';
import {
  fetchEasyBuyProductsFromDb,
  fetchEasyBuySettingsFromServer,
  fetchMyEasyBuyOrdersFromServer,
  fetchMyEasyBuyWalletSnapshot,
  provisionMonnifyEasyBuyAccount,
  verifyMonnifyEasyBuyTransfer,
  EasyBuyWalletSnapshot,
  MonnifyEasyBuyAccount,
  verifyEasyBuyStaffCode,
  VerifiedEasyBuyStaffResult,
  payEasyBuyOrderOnServer,
  sanitizeEasyBuyOrderCode,
  sanitizeEasyBuyLoanList,
} from '../../lib/easyBuyApi';
import { ProductStarBadge } from '../easybuy/ProductStarBadge';
import { UnionLoanSection } from '../easybuy/UnionLoanSection';
import {
  EasyBuyReceiptModal,
  buildEasyBuyReceiptFromRecord,
} from '../easybuy/EasyBuyReceiptModal';
import { EasyBuyProductDetailModal } from '../easybuy/EasyBuyProductDetailModal';
import { EasyBuyTermsModal } from '../easybuy/EasyBuyTermsModal';
import {
  EasyBuyFacePhotoScreen,
  EasyBuyPendingApplicationDraft,
  saveEasyBuyFaceDraft,
  loadEasyBuyFaceDraft,
  clearEasyBuyFaceDraft,
} from '../easybuy/EasyBuyFacePhotoScreen';
import { getThumbnailUrl } from '../../lib/imageOptimization';
import { isUserAuthenticated, savePostLoginRedirect } from '../../utils/platform';
import { replaceBrowserPath } from '../../utils/authGuard';
import {
  type EasyBuyUserActivity,
  loadLocalUserActivity,
  fetchEasyBuyActivityAndTrending,
  trackEasyBuyActivity,
  rankEasyBuyProducts,
  getForYouRecommendations,
  getTrendingProducts,
} from '../../utils/easyBuyRecommendations';

export const EasyBuyScreen: React.FC = () => {
  const {
    user,
    transactions,
    navigateTo,
    fetchSupabaseUserData,
    fetchUserTransactionsFromSupabase,
    refreshSaleCredit,
    refreshAllBalancesFromServer,
  } = useApp();
  const loadSeqRef = useRef<number>(0);
  const ebMainRef = useRef<HTMLElement | null>(null);
  const ebTouchStartYRef = useRef<number | null>(null);
  const [ebPullDistance, setEbPullDistance] = useState(0);
  const [ebPullRefreshing, setEbPullRefreshing] = useState(false);
  const isGuest = !isUserAuthenticated(user);

  // Top-level screen section: shopping/loans vs My Orders & Payments
  const [viewMode, setViewMode] = useState<'browse' | 'my_loans'>('browse');
  // PART 2: Two Loan Type Tabs on EasyBuy Home Page
  const [loanTab, setLoanTab] = useState<'personal' | 'union'>('personal');
  // When a user clicks "Take EasyBuy Loan with [Union Name]" from an Active Union
  const [selectedActiveUnion, setSelectedActiveUnion] = useState<EasyBuyUnion | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [visitSeed] = useState<string>(() => `${Date.now()}:${Math.random().toString(36).slice(2, 8)}`);
  const [categoryShuffleNonce, setCategoryShuffleNonce] = useState<number>(0);
  const [userActivity, setUserActivity] = useState<EasyBuyUserActivity>(() =>
    loadLocalUserActivity(user?.id)
  );
  const [trendingCounts, setTrendingCounts] = useState<Record<string, number>>({});
  const [inventory, setInventory] = useState<EasyBuyProduct[]>([]);
  const [inventoryLoading, setInventoryLoading] = useState<boolean>(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [myApplications, setMyApplications] = useState<EasyBuyApplication[]>([]);
  const [myLoans, setMyLoans] = useState<EasyBuyLoan[]>([]);
  const [settings, setSettings] = useState<EasyBuySettings>(() => getEasyBuySettings());
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);

  // Selected product for Product Detail Gallery page (Naznet Market style)
  const [detailProduct, setDetailProduct] = useState<EasyBuyProduct | null>(null);
  // Selected product for calculation & application modal
  const [selectedProduct, setSelectedProduct] = useState<EasyBuyProduct | null>(null);
  // PART 1: User MUST select an enabled duration before Apply
  const [selectedWeeks, setSelectedWeeks] = useState<EasyBuyDurationWeeks | null>(null);

  // Application form fields
  const { theme: shopTheme, isMilk } = useShopTheme();
  const [staffCodeInput, setStaffCodeInput] = useState('');
  const [staffLookupStatus, setStaffLookupStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  const [verifiedStaff, setVerifiedStaff] = useState<NonNullable<VerifiedEasyBuyStaffResult['staff']> | null>(null);
  const [staffLookupError, setStaffLookupError] = useState<string | null>(null);
  const [applicantName, setApplicantName] = useState(user?.fullName || '');
  const [applicantPhone, setApplicantPhone] = useState(user?.phoneNumber || '');
  const [ninNumber, setNinNumber] = useState('');
  const [homeAddress, setHomeAddress] = useState('');
  const [occupation, setOccupation] = useState('');
  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');
  const [guarantorRelationship] = useState('Relative / Colleague');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccessApp, setSubmitSuccessApp] = useState<EasyBuyApplication | null>(null);
  const [facePhotoDraft, setFacePhotoDraft] = useState<EasyBuyPendingApplicationDraft | null>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/easybuy-face-photo') {
      return loadEasyBuyFaceDraft();
    }
    return null;
  });
  const [showFacePhotoPage, setShowFacePhotoPage] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.location.pathname === '/easybuy-face-photo';
  });
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [liveEasyBuyBalance, setLiveEasyBuyBalance] = useState<number>(0);
  const [easyBuyWalletSnap, setEasyBuyWalletSnap] = useState<EasyBuyWalletSnapshot | null>(null);
  const [monnifyAccount, setMonnifyAccount] = useState<MonnifyEasyBuyAccount | null>(null);
  const [showMonnifyTransferModal, setShowMonnifyTransferModal] = useState(false);
  const [isProvisioningMonnify, setIsProvisioningMonnify] = useState(false);
  const [isVerifyingMonnify, setIsVerifyingMonnify] = useState(false);
  const [copiedMonnifyAcct, setCopiedMonnifyAcct] = useState(false);
  const [insufficientModal, setInsufficientModal] = useState<{
    title: string;
    required: number;
    currentBalance: number;
    label: string;
  } | null>(null);
  const [confirmPayModal, setConfirmPayModal] = useState<{
    loan: EasyBuyLoan;
    mode: 'weekly' | 'full';
    amount: number;
  } | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [scheduleLoan, setScheduleLoan] = useState<EasyBuyLoan | null>(null);

  // PART 3: Multi-Product EasyBuy Cart + Custom EasyBuy Receipt Modal
  const cartUserKey = user?.id || user?.phoneNumber || 'guest';
  const [cartItems, setCartItems] = useState<EasyBuyCartItem[]>(() => getEasyBuyCart(cartUserKey));
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [checkoutCartItems, setCheckoutCartItems] = useState<EasyBuyCartItem[] | null>(null);
  const [receiptModalData, setReceiptModalData] = useState<EasyBuyReceiptData | null>(null);

  useEffect(() => {
    setCartItems(getEasyBuyCart(cartUserKey));
  }, [cartUserKey]);

  const cartItemCount = useMemo(
    () => cartItems.reduce((sum, it) => sum + Math.max(1, Number(it.qty) || 1), 0),
    [cartItems]
  );
  const cartTotal = useMemo(
    () => cartItems.reduce((sum, it) => sum + Number(it.price || 0) * Math.max(1, Number(it.qty) || 1), 0),
    [cartItems]
  );

  const updateCart = (next: EasyBuyCartItem[]) => {
    setCartItems(next);
    saveEasyBuyCart(cartUserKey, next);
  };

  const handleAddToCart = (product: EasyBuyProduct, qtyToAdd = 1) => {
    if (product.stock <= 0) return;
    const safeAdd = Math.max(1, Math.min(product.stock || 50, Math.floor(qtyToAdd)));
    const mainImage = getEasyBuyProductMainImage(product);
    const existing = cartItems.find((it) => String(it.productId) === String(product.id));
    let next: EasyBuyCartItem[];
    if (existing) {
      next = cartItems.map((it) =>
        String(it.productId) === String(product.id)
          ? { ...it, image: mainImage || it.image, qty: Math.min(product.stock || 50, it.qty + safeAdd) }
          : it
      );
    } else {
      next = [
        ...cartItems,
        {
          productId: product.id,
          name: product.name,
          image: mainImage || product.image,
          price: product.sellPrice,
          qty: safeAdd,
          category: product.category,
        },
      ];
    }
    const nextTotal = next.reduce((s, i) => s + i.price * i.qty, 0);
    if (!isGuest) {
      const check = validateUserRemainingLoanAmount(nextTotal, limitUsage);
      if (!check.allowed) {
        notify(
          check.reason ||
            `Goods Credit Exceeded - You can still buy goods worth ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}.`,
          'err'
        );
        return;
      }
    }
    updateCart(next);
    notify(
      `Added ${safeAdd > 1 ? `${safeAdd}× ` : ''}"${product.name}" to Cart (₦${nextTotal.toLocaleString('en-NG')}${
        !isGuest && limitUsage.eligible
          ? ` / ₦${limitUsage.remainingLimit.toLocaleString('en-NG')} Goods Credit available`
          : ''
      })`
    );
  };

  const handleCartQtyChange = (productId: string | number, delta: number) => {
    const next = cartItems
      .map((it) =>
        String(it.productId) === String(productId) ? { ...it, qty: it.qty + delta } : it
      )
      .filter((it) => it.qty > 0);
    if (delta > 0 && !isGuest) {
      const nextTotal = next.reduce((s, i) => s + i.price * i.qty, 0);
      const check = validateUserRemainingLoanAmount(nextTotal, limitUsage);
      if (!check.allowed) {
        notify(
          check.reason ||
            `You can still buy goods worth ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}.`,
          'err'
        );
        return;
      }
    }
    updateCart(next);
  };

  const handleRemoveCartItem = (productId: string | number) => {
    updateCart(cartItems.filter((it) => String(it.productId) !== String(productId)));
  };

  // ONE Single Source of Truth: user.saleCredit (shared identically between Home Page and EasyBuy Page)
  const saleCredit = !isGuest
    ? user?.saleCredit ?? easyBuyWalletSnap?.saleCredit ?? null
    : null;

  const canonicalLoans = useMemo(
    () => sanitizeEasyBuyLoanList(myLoans.length > 0 ? myLoans : saleCredit?.orders || []),
    [myLoans, saleCredit?.orders]
  );

  const { activeOrders, completedOrders } = useMemo(() => {
    const active: EasyBuyLoan[] = [];
    const completed: EasyBuyLoan[] = [];
    for (const loan of canonicalLoans) {
      const st = String(loan.status || '').toLowerCase();
      if (st === 'repossessed') {
        completed.push(loan);
        continue;
      }
      const rem = Math.max(0, Number(loan.remainingBalance ?? loan.remainingAmount ?? 0) || 0);
      const isDone = st === 'completed' || rem <= 0 || loan.paidWeeks >= loan.totalWeeks;
      if (isDone) {
        completed.push(loan);
      } else {
        active.push(loan);
      }
    }
    return { activeOrders: active, completedOrders: completed };
  }, [canonicalLoans]);

  // Wallet 2 ONLY (EasyBuy Balance from ONE server source of truth: users.easybuy_balance)
  const effectiveEasyBuyBalance = Math.max(
    0,
    Math.round(
      Number(
        typeof user?.easyBuyBalance === 'number'
          ? user.easyBuyBalance
          : saleCredit?.easyBuyBalance ?? liveEasyBuyBalance ?? 0
      ) || 0
    )
  );

  const notify = (msg: string, type: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text: msg, type });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === msg ? null : prev));
    }, type === 'err' ? 5000 : 3500);
  };

  // Live Star Rating & Cumulative Remaining Goods Credit from ONE Server Field (`users.stars` / `users.star_level`)
  const userStars = isGuest
    ? 0
    : Math.max(
        1,
        Math.min(5, Math.floor(Number(user?.stars ?? saleCredit?.stars ?? 1) || 1))
      );
  const starInfo = useMemo(() => {
    const clamped = Math.max(1, Math.min(5, userStars || 1)) as StarTier;
    const serverLevel = user?.starLevel || saleCredit?.starLevel || STAR_LEVEL_BY_RATING[clamped] || 'BEGINNER';
    return {
      stars: clamped,
      level: serverLevel,
      totalTransactions: Math.max(0, Math.floor(Number(user?.qualifyingTxCount ?? 0))),
      nextStarAt: null as number | null,
      progressPercent: 100,
    };
  }, [userStars, user?.starLevel, user?.qualifyingTxCount, saleCredit?.starLevel]);

  const userLoanLimit = useMemo(() => {
    if (isGuest) return null;
    const base = getUserLoanLimit(userStars, settings);
    if (!saleCredit) return base;
    return {
      ...base,
      stars: saleCredit.stars,
      eligible: saleCredit.eligible,
      maxAmount: saleCredit.totalApprovedCredit,
    };
  }, [isGuest, userStars, settings, saleCredit]);

  const limitUsage = useMemo(() => {
    if (saleCredit) {
      const maxLimit = Math.max(0, Math.round(saleCredit.totalApprovedCredit));
      const remainingGoodsPayment = Math.max(0, Math.round(saleCredit.remainingGoodsPayment));
      const goodsCreditAvailable = Math.max(0, Math.round(saleCredit.goodsCreditAvailable));
      const activeBreakdown = activeOrders
        .map((l) => Math.max(0, Math.round(Number(l.remainingBalance ?? l.remainingAmount ?? 0) || 0)))
        .filter((v) => v > 0);
      const usedBreakdownText =
        activeBreakdown.length > 0
          ? `(${activeBreakdown.map((amt) => `₦${amt.toLocaleString('en-NG')}`).join(' + ')})`
          : '';
      const usedPercent =
        maxLimit > 0 ? Math.min(100, Math.round((remainingGoodsPayment / maxLimit) * 100)) : 0;

      return {
        stars: saleCredit.stars,
        eligible: Boolean(saleCredit.eligible && saleCredit.stars >= 2 && maxLimit > 0),
        minAmount: userLoanLimit?.minAmount ?? 1000,
        maxLimit,
        activeOrdersUsed: remainingGoodsPayment,
        pendingAppsUsed: Math.max(0, Math.round(saleCredit.pendingReservedTotal ?? 0)),
        usedBreakdown: activeBreakdown,
        usedBreakdownText,
        usedLimit: remainingGoodsPayment,
        remainingLimit: goodsCreditAvailable,
        usedPercent,
      };
    }
    return computeUserEasyBuyLimitUsage(userStars, settings, canonicalLoans, myApplications);
  }, [saleCredit, activeOrders, userLoanLimit?.minAmount, userStars, settings, canonicalLoans, myApplications]);

  useEffect(() => {
    if (isGuest || !user?.id) return;
    syncUserStars(String(user.id));
  }, [isGuest, user?.id]);

  const userUid = useMemo(() => {
    if (user?.referralCode) return String(user.referralCode).toUpperCase();
    const digits = (user?.phoneNumber || '').replace(/\D/g, '');
    return digits.length >= 4 ? `NAZ-${digits.slice(-4)}` : 'NAZ-0000';
  }, [user?.referralCode, user?.phoneNumber]);

  const enabledDurations = useMemo(
    () => settings.durations.filter((d) => d.enabled),
    [settings.durations]
  );

  // PART 1: Loan Duration strictly controlled by user's Star rating
  const allowedDurationsForUser = useMemo(() => {
    if (isGuest) return enabledDurations;
    return getDurationsByStar(userStars, settings);
  }, [isGuest, enabledDurations, userStars, settings]);

  const previewWeeks: EasyBuyDurationWeeks = useMemo(() => {
    if (!isGuest && allowedDurationsForUser.length > 0) {
      return allowedDurationsForUser[0].weeks;
    }
    if (enabledDurations.length === 0) return 4;
    return enabledDurations[0].weeks;
  }, [isGuest, allowedDurationsForUser, enabledDurations]);

  const enabledDurationsSummary = useMemo(() => {
    const list = !isGuest && allowedDurationsForUser.length > 0 ? allowedDurationsForUser : enabledDurations;
    if (list.length === 0) return 'Flexible Weekly Plans';
    return list.map((d) => `${d.weeks}w`).join(' / ') + ' Plans';
  }, [isGuest, allowedDurationsForUser, enabledDurations]);

  const loadData = async () => {
    const seq = ++loadSeqRef.current;
    setSettings(getEasyBuySettings());
    setInventoryLoading(true);
    const productsRes = await fetchEasyBuyProductsFromDb({ adminAll: false });
    if (seq === loadSeqRef.current) {
      if (productsRes.ok) {
        setInventory(productsRes.products);
        setInventoryError(null);
      } else {
        setInventory([]);
        setInventoryError(productsRes.error || 'Could not load EasyBuy products from DB.');
      }
      setInventoryLoading(false);
    }

    if (isGuest || !user?.id) {
      if (seq === loadSeqRef.current) {
        setMyApplications([]);
        setMyLoans([]);
        setLiveEasyBuyBalance(0);
        setEasyBuyWalletSnap(null);
        setMonnifyAccount(null);
      }
      return;
    }

    setOrdersLoading(true);
    const [res, walSnap] = await Promise.all([
      fetchMyEasyBuyOrdersFromServer(),
      fetchMyEasyBuyWalletSnapshot(),
    ]);
    // Discard stale out-of-order response so newer balance/orders are never overwritten
    if (seq !== loadSeqRef.current) return;
    if (res.ok) {
      setMyApplications(res.applications);
      setMyLoans(sanitizeEasyBuyLoanList(res.orders));
      if (typeof res.easybuyBalance === 'number') {
        setLiveEasyBuyBalance(res.easybuyBalance);
      }
      if (res.monnifyAccount) {
        setMonnifyAccount(res.monnifyAccount);
      }
    } else {
      setMyApplications([]);
      setMyLoans([]);
    }
    if (walSnap) {
      setEasyBuyWalletSnap(walSnap);
      setLiveEasyBuyBalance(walSnap.easybuyBalance);
      if (walSnap.monnifyAccount) {
        setMonnifyAccount(walSnap.monnifyAccount);
      }
    }
    setOrdersLoading(false);
  };

  const handleCopyMonnifyAccount = () => {
    const num = monnifyAccount?.accountNumber;
    if (!num) return;
    navigator.clipboard.writeText(num).catch(() => {});
    setCopiedMonnifyAcct(true);
    setTimeout(() => setCopiedMonnifyAcct(false), 2000);
  };

  const handleProvisionMonnifyAccount = async () => {
    if (isProvisioningMonnify) return;
    setIsProvisioningMonnify(true);
    const res = await provisionMonnifyEasyBuyAccount();
    setIsProvisioningMonnify(false);
    if (res.success && res.monnifyAccount) {
      setMonnifyAccount(res.monnifyAccount);
      notify('Monnify EasyBuy Reserved Account is ready!');
    } else {
      notify(res.message || 'Monnify Reserved Account not available yet.', 'err');
    }
  };

  const handleVerifyMonnifyTransfer = async () => {
    if (isVerifyingMonnify) return;
    setIsVerifyingMonnify(true);
    const res = await verifyMonnifyEasyBuyTransfer();
    setIsVerifyingMonnify(false);
    if (res.success) {
      if (typeof res.easybuyBalance === 'number') {
        setLiveEasyBuyBalance(res.easybuyBalance);
      }
      notify(res.message || 'Checked Monnify Bank Transfer status!');
      await Promise.all([loadData(), refreshSaleCredit?.()]);
    } else {
      notify(res.message || 'Unable to verify Monnify Bank Transfer right now.', 'err');
    }
  };

  useEffect(() => {
    // Clear any legacy browser-shared localStorage EasyBuy caches so PocketBase is the single source of truth
    clearLegacyEasyBuyInventoryCache();
    try {
      localStorage.removeItem('naznet_easybuy_applications');
      localStorage.removeItem('naznet_easybuy_loans');
    } catch {
      // ignore
    }
    loadData();
    let mounted = true;
    fetchEasyBuySettingsFromServer().then((fresh) => {
      if (mounted) setSettings(fresh);
    });

    const handler = () => {
      loadData();
    };
    window.addEventListener('naznet_easybuy_updated', handler);
    return () => {
      mounted = false;
      window.removeEventListener('naznet_easybuy_updated', handler);
    };
  }, [user?.id, isGuest]);

  // Load silent user_activity + anonymized Trending counts from server on every mount
  useEffect(() => {
    let active = true;
    const local = loadLocalUserActivity(user?.id);
    setUserActivity(local);
    fetchEasyBuyActivityAndTrending(user?.id).then((res) => {
      if (!active) return;
      setUserActivity(res.activity);
      setTrendingCounts(res.trendingCounts);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Debounced silent search term tracking (keeps last 20 in user_activity.searchHistory)
  useEffect(() => {
    const term = searchQuery.trim();
    if (term.length < 2) return;
    const timer = setTimeout(() => {
      const updated = trackEasyBuyActivity(user?.id, { type: 'search', value: term });
      setUserActivity(updated);
    }, 900);
    return () => clearTimeout(timer);
  }, [searchQuery, user?.id]);

  const categories = [
    'All',
    'Clothes',
    'Vehicles',
    'Phone/Acce',
    'Electronics',
    'Appliances/Solar',
  ];

  const activeInventory = useMemo(
    () =>
      inventory.filter((item) => {
        if (item.isVisible === false) return false;
        if (item.status && item.status !== 'active') return false;
        return true;
      }),
    [inventory]
  );

  const effectiveVisitSeed = `${visitSeed}:${user?.id || 'guest'}:${categoryShuffleNonce}`;

  const categoryMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeInventory.filter((item) => {
      if (
        selectedCategory !== 'All' &&
        item.category?.toLowerCase() !== selectedCategory.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      const hay = `${item.name || ''} ${item.category || ''} ${item.description || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [activeInventory, selectedCategory, searchQuery]);

  // Dynamic Shuffle + Personalized Score Ranking (Score DESC with slight band shuffle)
  const filteredInventory = useMemo(
    () => rankEasyBuyProducts(categoryMatches, userActivity, effectiveVisitSeed),
    [categoryMatches, userActivity, effectiveVisitSeed]
  );

  // Curated "For You - Based on your search" (4-6 items)
  const forYouSection = useMemo(
    () => getForYouRecommendations(activeInventory, userActivity, effectiveVisitSeed, 6),
    [activeInventory, userActivity, effectiveVisitSeed]
  );

  // Curated "Trending - Others are buying" (4-6 items)
  const trendingProducts = useMemo(
    () => getTrendingProducts(activeInventory, trendingCounts, effectiveVisitSeed, 6),
    [activeInventory, trendingCounts, effectiveVisitSeed]
  );

  const handleSelectCategoryTab = (cat: string) => {
    setSelectedCategory(cat);
    setCategoryShuffleNonce((n) => n + 1);
    if (cat !== 'All') {
      const updated = trackEasyBuyActivity(user?.id, { type: 'view_category', value: cat });
      setUserActivity(updated);
    }
  };

  const handleProductCardClick = (item: EasyBuyProduct) => {
    const updated = trackEasyBuyActivity(user?.id, {
      type: 'click_product',
      productId: String(item.id),
      category: item.category,
    });
    setUserActivity(updated);
    setDetailProduct(item);
  };

  const pickDefaultWeeksForPrice = (price: number): EasyBuyDurationWeeks | null => {
    if (allowedDurationsForUser.length === 0) return null;
    const productMax = getMaxDurationForProduct(price, settings);
    if (allowedDurationsForUser.some((d) => d.weeks === productMax)) {
      return productMax;
    }
    return allowedDurationsForUser[allowedDurationsForUser.length - 1].weeks;
  };

  const handleOpenCalculation = (
    product: EasyBuyProduct,
    preferredWeeks?: EasyBuyDurationWeeks | null,
    qty = 1
  ) => {
    const safeQty = Math.max(1, Math.min(product.stock || 50, Math.floor(qty)));
    const mainImg = getEasyBuyProductMainImage(product) || product.image;
    let targetProduct: EasyBuyProduct = { ...product, image: mainImg };

    if (safeQty > 1) {
      const multiTotal = Number(product.sellPrice || 0) * safeQty;
      targetProduct = {
        ...product,
        name: `${product.name} (x${safeQty})`,
        sellPrice: multiTotal,
        image: mainImg,
      };
      setCheckoutCartItems([
        {
          productId: product.id,
          name: product.name,
          image: mainImg,
          price: product.sellPrice,
          qty: safeQty,
          category: product.category,
        },
      ]);
    } else {
      setCheckoutCartItems(null);
    }

    setSelectedProduct(targetProduct);
    // Respect preferred duration from Product Detail if allowed; otherwise default to per-star max duration
    const chosenWeeks =
      preferredWeeks && allowedDurationsForUser.some((d) => d.weeks === preferredWeeks)
        ? preferredWeeks
        : pickDefaultWeeksForPrice(targetProduct.sellPrice);
    setSelectedWeeks(chosenWeeks);
    setStaffCodeInput('');
    setStaffLookupStatus('idle');
    setVerifiedStaff(null);
    setStaffLookupError(null);
    setApplicantName(user?.fullName || '');
    setApplicantPhone(user?.phoneNumber || '');
    setNinNumber('');
    setHomeAddress('');
    setOccupation('');
    setGuarantorName('');
    setGuarantorPhone('');
    setAgreedTerms(false);
    setFormError(null);
    setSubmitSuccessApp(null);
  };

  const handleCheckoutCartWithEasyBuy = () => {
    if (cartItems.length === 0) return;
    if (isGuest) {
      setCartModalOpen(false);
      savePostLoginRedirect(
        'easybuy',
        'Sign in or Register to checkout your EasyBuy Cart.'
      );
      navigateTo('auth');
      return;
    }
    const limitCheck = validateUserRemainingLoanAmount(cartTotal, limitUsage);
    if (!limitCheck.allowed) {
      notify(limitCheck.reason || 'Cart total exceeds your available Goods Credit.', 'err');
      return;
    }
    const totalUnits = cartItems.reduce((s, i) => s + i.qty, 0);
    const summaryProduct: EasyBuyProduct = {
      id: `CART-${Date.now()}`,
      name:
        cartItems.length === 1
          ? `${cartItems[0].name}${cartItems[0].qty > 1 ? ` (x${cartItems[0].qty})` : ''}`
          : `${cartItems[0].name} + ${cartItems.length - 1} more (${totalUnits} items)`,
      myCost: 0,
      sellPrice: cartTotal,
      stock: 99,
      category: 'Multi-Item Cart',
      image: cartItems[0].image,
    };
    setCheckoutCartItems([...cartItems]);
    setCartModalOpen(false);
    setSelectedProduct(summaryProduct);
    setSelectedWeeks(pickDefaultWeeksForPrice(cartTotal));
    setStaffCodeInput('');
    setStaffLookupStatus('idle');
    setVerifiedStaff(null);
    setStaffLookupError(null);
    setApplicantName(user?.fullName || '');
    setApplicantPhone(user?.phoneNumber || '');
    setNinNumber('');
    setHomeAddress('');
    setOccupation('');
    setGuarantorName('');
    setGuarantorPhone('');
    setAgreedTerms(false);
    setFormError(null);
    setSubmitSuccessApp(null);
  };

  // Live debounced verification of EasyBuy Staff Code against easybuy_staffs DB
  useEffect(() => {
    if (!selectedProduct) return;
    const clean = staffCodeInput.trim().toUpperCase();
    if (!clean) {
      setStaffLookupStatus('idle');
      setVerifiedStaff(null);
      setStaffLookupError(null);
      return;
    }
    let cancelled = false;
    setStaffLookupStatus('checking');
    setStaffLookupError(null);
    const timer = window.setTimeout(async () => {
      const res = await verifyEasyBuyStaffCode(clean);
      if (cancelled) return;
      if (res.found && res.staff) {
        setVerifiedStaff(res.staff);
        setStaffLookupStatus('valid');
        setStaffLookupError(null);
      } else {
        setVerifiedStaff(null);
        setStaffLookupStatus('invalid');
        setStaffLookupError(
          res.message || 'Invalid Staff Code. Please ask your handling staff for their Staff Code.'
        );
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [staffCodeInput, selectedProduct]);

  // Keep selectedWeeks synced to an allowed duration whenever star rating or settings update
  useEffect(() => {
    if (!selectedProduct) return;
    if (allowedDurationsForUser.length === 0) {
      setSelectedWeeks(null);
      return;
    }
    if (!selectedWeeks || !allowedDurationsForUser.some((d) => d.weeks === selectedWeeks)) {
      const productMax = getMaxDurationForProduct(selectedProduct.sellPrice, settings);
      const preferred = allowedDurationsForUser.some((d) => d.weeks === productMax)
        ? productMax
        : allowedDurationsForUser[allowedDurationsForUser.length - 1].weeks;
      setSelectedWeeks(preferred);
    }
  }, [selectedProduct, allowedDurationsForUser, selectedWeeks, settings]);

  // Validate product price against user's cumulative REMAINING star loan limit
  const selectedProductLimitCheck = useMemo(() => {
    if (!selectedProduct || isGuest) return null;
    return validateUserRemainingLoanAmount(selectedProduct.sellPrice, limitUsage);
  }, [selectedProduct, isGuest, limitUsage]);

  // Live repayment breakdown once duration is selected
  const selectedPlan = useMemo(() => {
    if (!selectedProduct || !selectedWeeks) return null;
    return calculateEasyBuyPlan(selectedProduct.sellPrice, selectedWeeks, settings);
  }, [selectedProduct, selectedWeeks, settings]);

  const selectedProductBadge = useMemo(() => {
    if (!selectedProduct) return null;
    return getProductStarBadge(selectedProduct.sellPrice, settings);
  }, [selectedProduct, settings]);

  const syncWalletAndTransactions = async () => {
    try {
      if (user?.id) {
        await Promise.all([
          fetchSupabaseUserData?.(String(user.id)),
          fetchUserTransactionsFromSupabase?.(String(user.id)),
          refreshSaleCredit?.(),
          syncUserStars(String(user.id)),
        ]);
      }
    } catch {
      // non-fatal
    }
  };

  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;

    if (isGuest) {
      savePostLoginRedirect(
        'easybuy',
        'Sign in or Register to apply for EasyBuy pay-weekly products.'
      );
      navigateTo('auth');
      return;
    }

    setFormError(null);

    // 1. Enforce Cumulative Goods Credit (applies to Personal EasyBuy & Group Buy)
    const limitCheck = validateUserRemainingLoanAmount(selectedProduct.sellPrice, limitUsage);
    if (!limitCheck.allowed) {
      setFormError(limitCheck.reason || 'This order exceeds your available Goods Credit.');
      return;
    }

    // 2. Require selected duration to be strictly allowed for user's Star rating
    if (userStars < 2 || allowedDurationsForUser.length === 0) {
      setFormError('Not Eligible - Minimum 2 Stars Required to apply for EasyBuy.');
      return;
    }
    if (!selectedWeeks) {
      setFormError('Please select an installment duration before submitting your application.');
      return;
    }
    const durationConfig = allowedDurationsForUser.find((d) => d.weeks === selectedWeeks);
    if (!durationConfig) {
      setFormError('Selected duration is not available for your current star rating.');
      return;
    }

    // 3. REQUIRED: Staff Code Validation against easybuy_staffs collection
    const cleanStaffCode = staffCodeInput.trim().toUpperCase();
    if (!cleanStaffCode) {
      const msg = 'You must enter the Staff Code of the staff handling you.';
      setStaffLookupStatus('invalid');
      setStaffLookupError(msg);
      setFormError(msg);
      return;
    }

    let confirmedStaff = verifiedStaff;
    if (!confirmedStaff || confirmedStaff.personalCode.toUpperCase() !== cleanStaffCode) {
      setIsSubmitting(true);
      const checkRes = await verifyEasyBuyStaffCode(cleanStaffCode);
      setIsSubmitting(false);
      if (!checkRes.found || !checkRes.staff) {
        const msg =
          checkRes.message ||
          'Invalid Staff Code. Please ask your handling staff for their Staff Code.';
        setVerifiedStaff(null);
        setStaffLookupStatus('invalid');
        setStaffLookupError(msg);
        setFormError(msg);
        return;
      }
      confirmedStaff = checkRes.staff;
      setVerifiedStaff(checkRes.staff);
      setStaffLookupStatus('valid');
      setStaffLookupError(null);
    }

    if (!applicantName.trim()) {
      setFormError('Please enter your full name');
      return;
    }
    if (!applicantPhone.trim() || applicantPhone.replace(/\D/g, '').length < 10) {
      setFormError('Please enter a valid phone number (at least 10 digits)');
      return;
    }
    if (!ninNumber.trim() || ninNumber.trim().length < 10) {
      setFormError('Please enter a valid NIN number (11 digits)');
      return;
    }
    if (!homeAddress.trim() || homeAddress.trim().length < 6) {
      setFormError('Please enter your complete residential address');
      return;
    }
    if (!guarantorName.trim()) {
      setFormError('Please enter guarantor name');
      return;
    }
    if (!guarantorPhone.trim() || guarantorPhone.replace(/\D/g, '').length < 10) {
      setFormError('Please enter guarantor phone number');
      return;
    }
    if (!agreedTerms) {
      setFormError('You must agree to EasyBuy Terms & Conditions to continue.');
      return;
    }

    const plan = calculateEasyBuyPlan(selectedProduct.sellPrice, selectedWeeks, settings);

    // STEP 2 FLOW: Do NOT send to Pending yet! Proceed to Face Photo Circle page (/easybuy-face-photo)
    const draft: EasyBuyPendingApplicationDraft = {
      productId: selectedProduct.id,
      productName: selectedProduct.name,
      productImage: selectedProduct.image,
      sellPrice: selectedProduct.sellPrice,
      weeksDuration: plan.weeks,
      downPercent: plan.downPercent,
      downPayment: plan.downPayment,
      weeklyPayment: plan.weeklyPayment,
      customerName: applicantName.trim(),
      customerPhone: applicantPhone.trim(),
      nin: ninNumber.trim(),
      homeAddress: homeAddress.trim(),
      occupation: occupation.trim() || 'Business Owner / Trader',
      guarantorName: guarantorName.trim(),
      guarantorPhone: guarantorPhone.trim(),
      guarantorRelationship,
      loanType: selectedActiveUnion ? 'union' : 'personal',
      unionId: selectedActiveUnion?.id,
      unionName: selectedActiveUnion?.name,
      items: checkoutCartItems && checkoutCartItems.length > 0 ? checkoutCartItems : undefined,
      staff: confirmedStaff,
    };

    saveEasyBuyFaceDraft(draft);
    setFacePhotoDraft(draft);
    setShowFacePhotoPage(true);
    try {
      window.history.pushState(null, '', '/easybuy-face-photo');
    } catch {
      // ignore iframe history errors
    }
  };

  const handleRequestRepayment = (loan: EasyBuyLoan, mode: 'weekly' | 'full') => {
    const remaining = Number(loan.remainingBalance ?? loan.remainingAmount ?? 0);
    const weekly = Number(loan.weeklyPayment ?? loan.weeklyAmount ?? 0);
    const isLastWeek = loan.paidWeeks + 1 >= loan.totalWeeks;
    const payAmt =
      mode === 'full' ? remaining : isLastWeek ? remaining : Math.min(remaining, weekly);

    if (effectiveEasyBuyBalance < payAmt) {
      setInsufficientModal({
        title: 'Fund EasyBuy Balance via Monnify Bank Transfer',
        required: payAmt,
        currentBalance: effectiveEasyBuyBalance,
        label:
          mode === 'full'
            ? 'Full Remaining Goods Payment'
            : `Week ${Math.min(loan.totalWeeks, loan.paidWeeks + 1)}/${loan.totalWeeks} EasyBuy Payment`,
      });
      return;
    }

    setConfirmPayModal({ loan, mode, amount: payAmt });
  };

  const handleConfirmRepayment = async () => {
    if (!confirmPayModal) return;
    const { loan, mode, amount } = confirmPayModal;
    setPayingOrderId(loan.id);
    const res = await payEasyBuyOrderOnServer(loan.id, mode);
    setPayingOrderId(null);

    if (!res.success) {
      setConfirmPayModal(null);
      if (res.code === 'INSUFFICIENT_BALANCE') {
        const curBal =
          typeof res.currentBalance === 'number' ? res.currentBalance : effectiveEasyBuyBalance;
        setLiveEasyBuyBalance(curBal);
        if (res.monnifyAccount) setMonnifyAccount(res.monnifyAccount);
        setInsufficientModal({
          title: 'Fund EasyBuy Balance via Monnify Bank Transfer',
          required: res.required ?? amount,
          currentBalance: curBal,
          label: mode === 'full' ? 'Full Remaining Goods Payment' : 'Weekly EasyBuy Payment',
        });
        return;
      }
      notify(res.message || 'EasyBuy Payment failed. Please try again.', 'err');
      return;
    }

    // Refetch authoritative server balances BEFORE notifying success
    await Promise.all([
      refreshAllBalancesFromServer({ force: true }),
      loadData(),
      syncWalletAndTransactions(),
    ]);
    setConfirmPayModal(null);
    notify(
      res.completed
        ? `EasyBuy Completed 🎉 — ${loan.productName} is fully paid! Goods Credit restored.`
        : res.message || `₦${amount.toLocaleString()} paid from EasyBuy Balance!`
    );
  };

  const handleSelectActiveUnionToShop = (union: EasyBuyUnion) => {
    setSelectedActiveUnion(union);
    setLoanTab('personal');
    setViewMode('browse');
    notify(`Shopping with ${union.name} (Group Buy). Select goods within your Goods Credit.`);
  };

  if (showFacePhotoPage) {
    return (
      <EasyBuyFacePhotoScreen
        draft={facePhotoDraft}
        onBack={() => {
          setShowFacePhotoPage(false);
          replaceBrowserPath('/');
        }}
        onSubmitted={async (createdApp, newEasyBuyBalance) => {
          if (checkoutCartItems && checkoutCartItems.length > 0) {
            setCartItems([]);
            clearEasyBuyCart(cartUserKey);
            setCheckoutCartItems(null);
          }
          if (typeof newEasyBuyBalance === 'number') {
            setLiveEasyBuyBalance(newEasyBuyBalance);
          }
          setSubmitSuccessApp(createdApp);
          const purchasedCat =
            selectedProduct?.category ||
            (checkoutCartItems && checkoutCartItems[0]?.category) ||
            '';
          if (purchasedCat) {
            const updatedAct = trackEasyBuyActivity(user?.id, {
              type: 'purchase_category',
              category: purchasedCat,
            });
            setUserActivity(updatedAct);
          }
          await Promise.all([loadData(), syncWalletAndTransactions()]);
        }}
        onGoToMyOrders={() => {
          clearEasyBuyFaceDraft();
          setFacePhotoDraft(null);
          setShowFacePhotoPage(false);
          setSelectedProduct(null);
          setSubmitSuccessApp(null);
          setViewMode('my_loans');
          replaceBrowserPath('/');
        }}
      />
    );
  }

  return (
    <div
      data-shop-theme={shopTheme}
      className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white font-sans relative overflow-hidden selection:bg-purple-600 selection:text-white transition-colors duration-200"
    >
      {/* Status Bar */}
      <PhoneStatusBar dark={!isMilk} />

      {/* Inline Toast */}
      {toastMsg && (
        <div
          className={`absolute top-14 left-1/2 -translate-x-1/2 z-[80] px-3.5 py-2.5 rounded-xl text-white text-[11px] font-bold shadow-xl border max-w-[92%] text-center ${
            toastMsg.type === 'err'
              ? 'bg-rose-700 border-rose-400/70'
              : 'bg-emerald-600 border-emerald-400/50'
          }`}
        >
          {toastMsg.text}
        </div>
      )}

      {detailProduct ? (
        <EasyBuyProductDetailModal
          product={detailProduct}
          settings={settings}
          isGuest={isGuest}
          userStars={userStars}
          allowedDurations={allowedDurationsForUser}
          limitUsage={limitUsage}
          cartItemCount={cartItemCount}
          onClose={() => setDetailProduct(null)}
          onOpenCart={() => setCartModalOpen(true)}
          onAddToCart={(prod, q) => handleAddToCart(prod, q)}
          onBuyNow={(prod, weeks, q) => handleOpenCalculation(prod, weeks, q)}
        />
      ) : (
        <>
          {/* Top Header */}
          <header className="px-4 py-3 bg-[#130924] border-b border-purple-900/40 flex items-center justify-between sticky top-0 z-30 shadow-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigateTo(isGuest ? 'auth' : 'home')}
            className="w-8 h-8 rounded-full bg-purple-900/40 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition active:scale-95 shrink-0"
            aria-label={isGuest ? 'Back to Sign In' : 'Back to Home'}
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-black text-white tracking-tight truncate">
                Naznet EasyBuy
              </h1>
              <span className="text-[9px] bg-gradient-to-r from-purple-500 to-indigo-500 text-white font-black px-1.5 py-0.5 rounded-full uppercase tracking-wider shrink-0">
                Pay Weekly
              </span>
            </div>
            <p className="text-[10px] text-purple-300 truncate">
              {isGuest
                ? 'Browse Without Login • Login to Apply'
                : `${settings.downPercent}% Down • ${enabledDurationsSummary}`}
            </p>
          </div>
        </div>

        {/* Switch between EasyBuy Browse and My Orders & Payments + Theme Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-[#251545] p-0.5 rounded-xl border border-purple-800/60 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('browse')}
              className={`px-2 py-1 text-[10px] font-bold rounded-lg transition ${
                viewMode === 'browse'
                  ? 'bg-[#7B57FF] text-white shadow-xs'
                  : 'text-purple-300 hover:text-white'
              }`}
            >
              EasyBuy
            </button>
            <button
              type="button"
              onClick={() => {
                if (isGuest) {
                  savePostLoginRedirect(
                    'easybuy',
                    'Sign in or Register to view your EasyBuy applications and payments.'
                  );
                  navigateTo('auth');
                  return;
                }
                setViewMode('my_loans');
              }}
              className={`px-2 py-1 text-[10px] font-bold rounded-lg transition flex items-center gap-1 ${
                viewMode === 'my_loans'
                  ? 'bg-[#7B57FF] text-white shadow-xs'
                  : 'text-purple-300 hover:text-white'
              }`}
            >
              <span>My Orders</span>
              {!isGuest &&
                (activeOrders.length > 0 ||
                  myApplications.some(
                    (a) => a.status === 'pending' || a.status === 'pending_admin'
                  )) && (
                  <span className="w-3.5 h-3.5 rounded-full bg-rose-500 text-[9px] font-black text-white flex items-center justify-center">
                    {activeOrders.length +
                      myApplications.filter(
                        (a) => a.status === 'pending' || a.status === 'pending_admin'
                      ).length}
                  </span>
                )}
            </button>
          </div>
          <ShopThemeToggle compact />
        </div>
      </header>

      {/* Main Content Area (supports pull-to-refresh forcing fresh server fetch) */}
      <main
        ref={ebMainRef}
        className="flex-1 overflow-y-auto pb-24 scrollbar-none"
        onTouchStart={(e) => {
          if (ebMainRef.current && ebMainRef.current.scrollTop <= 2) {
            ebTouchStartYRef.current = e.touches[0]?.clientY ?? null;
          } else {
            ebTouchStartYRef.current = null;
          }
        }}
        onTouchMove={(e) => {
          if (ebTouchStartYRef.current === null || ebPullRefreshing) return;
          const dy = (e.touches[0]?.clientY ?? 0) - ebTouchStartYRef.current;
          if (dy > 0 && ebMainRef.current && ebMainRef.current.scrollTop <= 2) {
            setEbPullDistance(Math.min(72, Math.round(dy * 0.55)));
          }
        }}
        onTouchEnd={async () => {
          if (ebPullDistance >= 52 && !ebPullRefreshing) {
            setEbPullRefreshing(true);
            try {
              await Promise.all([refreshAllBalancesFromServer({ force: true }), loadData()]);
            } finally {
              setEbPullRefreshing(false);
              setEbPullDistance(0);
            }
          } else {
            setEbPullDistance(0);
          }
          ebTouchStartYRef.current = null;
        }}
      >
        {(ebPullDistance > 8 || ebPullRefreshing) && (
          <div className="flex items-center justify-center gap-1.5 py-2 text-[11px] font-bold text-purple-300">
            <RefreshCw className={`w-3.5 h-3.5 ${ebPullRefreshing ? 'animate-spin' : ''}`} />
            <span>
              {ebPullRefreshing
                ? 'Refreshing live EasyBuy data...'
                : ebPullDistance >= 52
                ? 'Release to refresh'
                : 'Pull to refresh'}
            </span>
          </div>
        )}
        {viewMode === 'browse' ? (
          <div className="p-3 space-y-3">
            {/* Two Top EasyBuy Tabs — Personal EasyBuy | Group Buy */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#130924] border border-purple-800/60">
              <button
                type="button"
                onClick={() => setLoanTab('personal')}
                className={`py-2.5 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 ${
                  loanTab === 'personal'
                    ? 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white shadow-md shadow-purple-900/40'
                    : 'text-purple-300 hover:text-white'
                }`}
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>Personal EasyBuy</span>
              </button>
              <button
                type="button"
                onClick={() => setLoanTab('union')}
                className={`py-2.5 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 ${
                  loanTab === 'union'
                    ? 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white shadow-md shadow-purple-900/40'
                    : 'text-purple-300 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Group Buy</span>
              </button>
            </div>

            {/* Guest Browse Notice */}
            {isGuest && (
              <div className="p-3 rounded-2xl bg-[#251545] border border-amber-500/40 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-black text-amber-300">
                    Browsing EasyBuy as Guest
                  </p>
                  <p className="text-[10px] text-purple-200 leading-snug">
                    Preview Goods Credit &amp; Pay Small Small weekly plans freely. Sign in to buy goods or join Group Buy.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    savePostLoginRedirect(
                      'easybuy',
                      'Sign in or Register to buy goods on installment with EasyBuy.'
                    );
                    navigateTo('auth');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-[10px] font-black shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            )}

            {/* User Star Rating & Cumulative Remaining Loan Limit Banner (Logged-in users) */}
            {!isGuest && userLoanLimit && (
              <div
                className={`p-3 rounded-2xl border space-y-2 ${
                  userLoanLimit.eligible
                    ? 'bg-gradient-to-r from-[#23143f] via-[#2a1750] to-[#1f1238] border-purple-700/60'
                    : 'bg-rose-950/50 border-rose-500/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={`w-3.5 h-3.5 ${
                              n <= userStars
                                ? 'text-[#FFD700] fill-[#FFD700]'
                                : 'text-white/30 fill-transparent'
                            }`}
                          />
                        ))}
                      </span>
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                        {userStars} {userStars === 1 ? 'Star' : 'Stars'} • {starInfo.level}
                      </span>
                      <span className="text-[9px] font-mono text-purple-300 bg-purple-950/70 px-1.5 py-0.5 rounded">
                        UID: {userUid}
                      </span>
                    </div>
                    {userLoanLimit.eligible ? (
                      <p className="text-[11px] font-black text-white leading-snug">
                        <span className="text-purple-200">
                          Goods Credit: ₦{limitUsage.maxLimit.toLocaleString('en-NG')}
                        </span>{' '}
                        <span className="text-purple-500">|</span>{' '}
                        <span className="text-amber-300">
                          Goods Taken: ₦{limitUsage.usedLimit.toLocaleString('en-NG')}
                          {limitUsage.usedBreakdownText ? ` ${limitUsage.usedBreakdownText}` : ''}
                        </span>{' '}
                        <span className="text-purple-500">|</span>{' '}
                        <span
                          className={
                            limitUsage.remainingLimit > 0 ? 'text-emerald-300' : 'text-rose-400'
                          }
                        >
                          {limitUsage.remainingLimit > 0
                            ? `You can still buy goods worth: ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}`
                            : 'You can still buy goods worth: ₦0 - Make an EasyBuy Payment to unlock'}
                        </span>
                      </p>
                    ) : (
                      <p className="text-[11px] font-bold text-rose-300 leading-snug">
                        1 Star — Not Eligible yet. Complete {Math.max(1, 10 - transactions.length)} more
                        transactions to unlock 2 Stars (₦1,000 - ₦20,000 Goods Credit).
                      </p>
                    )}
                  </div>

                  {!userLoanLimit.eligible && (
                    <button
                      type="button"
                      onClick={() => navigateTo('buy_data')}
                      className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-[10px] font-black shrink-0"
                    >
                      Upgrade Star
                    </button>
                  )}
                </div>

                {/* Cumulative Used Goods Credit Progress Bar */}
                {userLoanLimit.eligible && (
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-purple-950/90 border border-purple-800/70 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          limitUsage.usedPercent >= 90
                            ? 'bg-gradient-to-r from-rose-500 to-red-500'
                            : limitUsage.usedPercent >= 60
                            ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                            : 'bg-gradient-to-r from-emerald-400 to-teal-400'
                        }`}
                        style={{ width: `${limitUsage.usedPercent}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[9.5px] font-bold">
                      <span
                        className={
                          limitUsage.usedPercent >= 90 ? 'text-rose-300' : 'text-purple-300'
                        }
                      >
                        Goods Taken: {limitUsage.usedPercent}% of ₦
                        {limitUsage.maxLimit.toLocaleString('en-NG')}
                      </span>
                      <span
                        className={
                          limitUsage.remainingLimit > 0 ? 'text-emerald-300' : 'text-rose-300'
                        }
                      >
                        {limitUsage.remainingLimit > 0
                          ? `You can still buy goods worth: ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}`
                          : 'Goods Credit Full — Pay via Monnify to unlock'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Wallet 2 Quick Bar: EasyBuy Balance (Monnify ONLY) */}
                <div className="pt-2 border-t border-purple-800/50 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[9.5px] uppercase tracking-wider font-black text-teal-300 block">
                      EasyBuy Balance (Monnify ONLY)
                    </span>
                    <span className="text-sm font-black text-white">
                      ₦{effectiveEasyBuyBalance.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMonnifyTransferModal(true)}
                    className="px-2.5 py-1.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Building2 className="w-3 h-3" />
                    <span>Pay via Bank Transfer (Monnify)</span>
                  </button>
                </div>
              </div>
            )}

            {/* ================= TAB 2: GROUP BUY ================= */}
            {loanTab === 'union' ? (
              <UnionLoanSection
                currentUser={{
                  userId: user?.id || user?.phoneNumber || 'guest',
                  uid: userUid,
                  name: user?.fullName || 'Naznet User',
                  phone: user?.phoneNumber || '',
                  photo: user?.avatarUrl,
                  stars: userStars,
                  level: starInfo.level,
                }}
                isGuest={isGuest}
                settings={settings}
                limitUsage={limitUsage}
                onRequireLogin={() => {
                  savePostLoginRedirect(
                    'easybuy',
                    'Sign in or Register to create or join a Naznet EasyBuy Group Buy.'
                  );
                  navigateTo('auth');
                }}
                onSelectActiveUnionToShop={handleSelectActiveUnionToShop}
                onNotify={(m) => notify(m)}
              />
            ) : (
              /* ================= TAB 1: PERSONAL EASYBUY (or Active Group Buy Mode) ================= */
              <>
                {/* Active Group Buy Mode Banner */}
                {selectedActiveUnion && (
                  <div className="p-3 rounded-2xl bg-emerald-950/60 border border-emerald-500/50 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="text-[11px] font-black text-emerald-300 truncate">
                          Group Buy Mode: {selectedActiveUnion.name}
                        </span>
                      </div>
                      <p className="text-[10px] text-emerald-200/80 mt-0.5">
                        Select goods below. Your personal Goods Credit applies.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedActiveUnion(null)}
                      className="px-2.5 py-1 rounded-xl bg-black/40 border border-emerald-500/40 text-emerald-200 text-[10px] font-bold shrink-0 hover:bg-black/60"
                    >
                      Exit Group
                    </button>
                  </div>
                )}

                {/* Dynamic Duration & Cart Bar */}
                <div className="p-3 rounded-2xl bg-gradient-to-r from-purple-900/70 via-indigo-900/50 to-purple-900/70 border border-purple-700/50 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-black uppercase text-amber-400 tracking-wider flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      {selectedActiveUnion ? 'GROUP BUY INSTALLMENT CATALOG' : 'PAY SMALL SMALL • GOODS ON INSTALLMENT'}
                    </span>
                    <p className="text-xs font-bold text-white mt-0.5 truncate">
                      {settings.downPercent}% Down •{' '}
                      {!isGuest && allowedDurationsForUser.length > 0
                        ? `Your ${userStars}-Star Plan: ${allowedDurationsForUser
                            .map((d) => `${d.weeks} Weeks`)
                            .join(', ')}`
                        : `Star-Based Plans (${enabledDurations
                            .map((d) => `${d.weeks}`)
                            .join(', ')} Weeks)`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCartModalOpen(true)}
                    className={`px-3 py-2 rounded-xl border text-[11px] font-black shrink-0 inline-flex items-center gap-1.5 cursor-pointer transition active:scale-95 ${
                      cartItemCount > 0
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 border-amber-300/70 text-slate-950 shadow-md'
                        : 'bg-[#251545] border-purple-500/50 text-purple-100 hover:bg-[#311c5b]'
                    }`}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>
                      Cart ({cartItemCount})
                      {cartItemCount > 0 ? ` • ₦${cartTotal.toLocaleString()}` : ''}
                    </span>
                  </button>
                </div>

                {/* Search Input (silently powers personalized recommendations) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const term = searchQuery.trim();
                    if (term.length >= 2) {
                      const updated = trackEasyBuyActivity(user?.id, { type: 'search', value: term });
                      setUserActivity(updated);
                    }
                  }}
                  className="relative"
                >
                  <Search className="w-3.5 h-3.5 text-purple-300/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search EasyBuy goods (e.g. charger, power bank, shoes...)"
                    className={`w-full pl-9 pr-8 py-2 rounded-xl text-xs font-medium border focus:outline-none transition ${
                      isMilk
                        ? 'bg-[#FFF9F0] border-[#E7D4BA] text-[#3B2818] placeholder-[#9C7F63] focus:border-[#AF2EBF]'
                        : 'bg-[#21123d] border-purple-800/60 text-white placeholder-purple-300/60 focus:border-purple-400'
                    }`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-purple-300 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>

                {/* Category Filter Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {categories.map((cat) => {
                    const isSelected = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectCategoryTab(cat)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition active:scale-95 ${
                          isSelected
                            ? isMilk
                              ? 'bg-[#AF2EBF] text-white shadow-sm'
                              : 'bg-[#7B57FF] text-white shadow-sm shadow-purple-900/40'
                            : isMilk
                            ? 'bg-[#FFF3DF] text-[#3B2818] border border-[#E7D4BA] hover:bg-[#FDEBD0]'
                            : 'bg-[#251545] text-purple-300 hover:text-white border border-purple-900/50'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>

                {/* DB Loading / Error / Empty States */}
                {inventoryError && (
                  <div className="p-3 rounded-2xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-[11px] flex items-center justify-between gap-2">
                    <span>{inventoryError}</span>
                    <button
                      type="button"
                      onClick={() => loadData()}
                      className="px-2.5 py-1 rounded-xl bg-rose-700 text-white font-bold text-[10px] shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {inventoryLoading && inventory.length === 0 ? (
                  <div className="py-12 flex flex-col items-center justify-center gap-2 text-purple-300 text-xs">
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>Loading EasyBuy products from PocketBase...</span>
                  </div>
                ) : filteredInventory.length === 0 ? (
                  <div className="py-10 px-4 rounded-2xl bg-[#23143f]/70 border border-purple-800/40 text-center space-y-1.5">
                    <Package className="w-8 h-8 text-purple-400/60 mx-auto" />
                    <p className="text-xs font-bold text-white">
                      {inventory.length === 0 ? 'No EasyBuy products available yet' : 'No products in this category'}
                    </p>
                    <p className="text-[11px] text-purple-300/80">
                      {inventory.length === 0
                        ? 'Products added by Admin in EasyBuy Manager will appear here immediately.'
                        : 'Try selecting "All" to view all available EasyBuy products.'}
                    </p>
                  </div>
                ) : null}

                {/* Curated Section 1: For You - Based on your search (shown on All tab with no active search query) */}
                {selectedCategory === 'All' &&
                  !searchQuery.trim() &&
                  forYouSection.items.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <h2
                          className={`text-xs font-black tracking-tight flex items-center gap-1.5 ${
                            isMilk ? 'text-[#3B2818]' : 'text-white'
                          }`}
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                          <span>For You - {forYouSection.topLabel}</span>
                        </h2>
                        <span className="text-[10px] font-bold text-purple-300">
                          {forYouSection.items.length} picks
                        </span>
                      </div>
                      <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-none snap-x snap-mandatory">
                        {forYouSection.items.map((item) => {
                          const displayWeeks = getMaxDurationForProduct(item.sellPrice, settings);
                          const previewPlan = calculateEasyBuyPlan(item.sellPrice, displayWeeks, settings);
                          const isOutOfStock = item.stock <= 0;
                          const limitStatus = !isGuest
                            ? validateUserRemainingLoanAmount(item.sellPrice, limitUsage)
                            : null;
                          const isOverUserLimit = Boolean(limitStatus && !limitStatus.allowed);
                          const mainImgUrl = getEasyBuyProductMainImage(item) || item.image;
                          return (
                            <div
                              key={`foryou-${item.id}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleProductCardClick(item)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleProductCardClick(item);
                                }
                              }}
                              className="w-[162px] h-[270px] shrink-0 snap-start bg-[#23143f] rounded-2xl border border-amber-400/40 overflow-hidden flex flex-col hover:border-amber-300 transition shadow-sm cursor-pointer group text-left"
                            >
                              <div className="relative w-full h-[148px] shrink-0 bg-purple-950/60 overflow-hidden">
                                <img
                                  src={getThumbnailUrl(mainImgUrl)}
                                  alt={item.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src =
                                      'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=700&auto=format&fit=crop&q=80';
                                  }}
                                />
                                <div className="absolute top-1.5 left-1.5 pointer-events-none">
                                  <ProductStarBadge price={item.sellPrice} settings={settings} compact />
                                </div>
                                <span
                                  className={`absolute bottom-1.5 left-1.5 text-[8px] font-black px-1.5 py-0.5 rounded uppercase leading-none ${
                                    isOutOfStock
                                      ? 'bg-rose-600/90 text-white'
                                      : 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/40'
                                  }`}
                                >
                                  {isOutOfStock ? 'OUT' : `${item.stock} LEFT`}
                                </span>
                              </div>
                              <div className="h-[122px] p-2 flex flex-col justify-between">
                                <div className="space-y-0.5 min-w-0">
                                  <h3 className="text-[11px] font-bold text-white truncate">
                                    {item.name}
                                  </h3>
                                  <p className="text-[11px] font-black text-white truncate">
                                    ₦{item.sellPrice.toLocaleString()}
                                  </p>
                                  <p className="text-[9.5px] text-emerald-400 font-bold truncate">
                                    Down ₦{previewPlan.downPayment.toLocaleString()} • ₦
                                    {previewPlan.weeklyPayment.toLocaleString()}/wk
                                  </p>
                                </div>
                                <div className="grid grid-cols-2 gap-1 pt-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddToCart(item);
                                    }}
                                    disabled={isOutOfStock}
                                    className="h-[26px] rounded-lg text-[10px] font-black bg-[#190c33] hover:bg-[#2a1554] text-amber-300 border border-amber-400/50 disabled:bg-slate-800 disabled:text-slate-500 cursor-pointer"
                                  >
                                    Add
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenCalculation(item);
                                    }}
                                    disabled={isOutOfStock}
                                    className={`h-[26px] rounded-lg text-[10px] font-black cursor-pointer ${
                                      isOutOfStock
                                        ? 'bg-slate-800 text-slate-500'
                                        : isOverUserLimit
                                        ? 'bg-rose-950/80 text-rose-200 border border-rose-500/50'
                                        : 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white'
                                    }`}
                                  >
                                    {isOverUserLimit ? 'Credit' : 'Buy'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* Section 2 Header: Discover More - Fresh Picks */}
                {filteredInventory.length > 0 && (
                  <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
                    <h2
                      className={`text-xs font-black tracking-tight flex items-center gap-1.5 ${
                        isMilk ? 'text-[#3B2818]' : 'text-white'
                      }`}
                    >
                      <ShoppingBag className="w-3.5 h-3.5 text-[#AF2EBF]" />
                      <span>
                        {searchQuery.trim()
                          ? `Search Results (${filteredInventory.length})`
                          : selectedCategory === 'All'
                          ? 'Discover More - Fresh Picks'
                          : `${selectedCategory} - Fresh Picks`}
                      </span>
                    </h2>
                  </div>
                )}

                {/* 2-Column Product Grid — Image-Dominant 340px Cards (210px Image / 130px Compact Details) */}
                <div className="grid grid-cols-2 gap-2.5">
                  {filteredInventory.map((item) => {
                    // PART 2: Show LAST / MAX duration for THIS product's required Star from Admin Settings
                    const displayWeeks = getMaxDurationForProduct(item.sellPrice, settings);
                    const previewPlan = calculateEasyBuyPlan(
                      item.sellPrice,
                      displayWeeks,
                      settings
                    );
                    const isOutOfStock = item.stock <= 0;
                    const limitStatus = !isGuest
                      ? validateUserRemainingLoanAmount(item.sellPrice, limitUsage)
                      : null;
                    const isOverUserLimit = Boolean(limitStatus && !limitStatus.allowed);

                    const productImages = getEasyBuyProductImages(item);
                    const mainImgUrl = getEasyBuyProductMainImage(item) || item.image;
                    const photoCount = productImages.length;

                    return (
                      <div
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleProductCardClick(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleProductCardClick(item);
                          }
                        }}
                        className="h-[340px] bg-[#23143f] rounded-2xl border border-purple-800/50 overflow-hidden flex flex-col hover:border-purple-400 transition shadow-sm cursor-pointer group text-left"
                      >
                        {/* Image Area: 210px (~62% of card), FULL WIDTH, cover fit, no padding */}
                        <div
                          onContextMenu={(e) => e.preventDefault()}
                          className="relative w-full h-[210px] shrink-0 bg-purple-950/60 overflow-hidden select-none [-webkit-touch-callout:none]"
                        >
                          <img
                            src={getThumbnailUrl(mainImgUrl)}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            onContextMenu={(e) => e.preventDefault()}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 pointer-events-none select-none [-webkit-touch-callout:none] [-webkit-user-drag:none]"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src =
                                'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=700&auto=format&fit=crop&q=80';
                            }}
                          />

                          {/* Top Row: Small Star Badge (Top-Left) + Category (Top-Right when >1 photo) */}
                          <div className="absolute top-1.5 left-1.5 right-1.5 flex items-start justify-between gap-1 pointer-events-none">
                            <ProductStarBadge price={item.sellPrice} settings={settings} compact />
                            {photoCount > 1 && (
                              <span className="text-[8px] bg-black/75 backdrop-blur-xs text-purple-100 px-1.5 py-0.5 rounded font-semibold leading-none truncate max-w-[74px]">
                                {item.category}
                              </span>
                            )}
                          </div>

                          {/* Bottom Row: Stock (Green, Bottom-Left) + Multi-Photo Badge or Category (Bottom-Right) */}
                          <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                            <span
                              className={`text-[8px] font-black px-1.5 py-0.5 rounded uppercase tracking-wide leading-none ${
                                isOutOfStock
                                  ? 'bg-rose-600/90 text-white'
                                  : 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/40'
                              }`}
                            >
                              {isOutOfStock ? 'OUT' : `${item.stock} IN STOCK`}
                            </span>
                            {photoCount > 1 ? (
                              <span className="text-[8px] bg-black/80 backdrop-blur-xs text-amber-200 border border-amber-400/40 px-1.5 py-0.5 rounded font-black leading-none inline-flex items-center gap-0.5 shrink-0">
                                <Camera className="w-2.5 h-2.5 text-amber-300" />
                                <span>{photoCount} Photos</span>
                              </span>
                            ) : (
                              <span className="text-[8px] bg-black/75 backdrop-blur-xs text-purple-100 px-1.5 py-0.5 rounded font-semibold leading-none truncate max-w-[78px]">
                                {item.category}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Text + Buttons Area: 130px (~38% of card), compact 3 lines + 28px buttons */}
                        <div className="h-[130px] p-2 flex flex-col justify-between overflow-hidden">
                          <div className="space-y-1 min-w-0">
                            {/* Line 1: Product Name — 1 line ONLY, 12px Bold, truncated */}
                            <h3
                              title={item.name}
                              className="text-[12px] font-bold text-white truncate leading-tight"
                            >
                              {item.name}
                            </h3>

                            {/* Line 2: Full Price — 1 line ONLY, 11px */}
                            <p className="text-[11px] font-black text-white truncate leading-tight">
                              Full Price: ₦{item.sellPrice.toLocaleString()}
                            </p>

                            {/* Line 3: Down + Weekly (Per-Star Max Duration) — 1 line ONLY, 10px */}
                            <p className="text-[10px] truncate leading-tight">
                              <span className="text-slate-300 font-semibold">
                                Down: ₦{previewPlan.downPayment.toLocaleString()}
                              </span>{' '}
                              <span className="text-purple-500">|</span>{' '}
                              <span className="text-emerald-400 font-black">
                                ₦{previewPlan.weeklyPayment.toLocaleString()}/wk ({previewPlan.weeks}w)
                              </span>
                            </p>
                          </div>

                          {/* Action Buttons Row: Height 28px, Font 11px */}
                          <div className="grid grid-cols-2 gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAddToCart(item);
                              }}
                              disabled={isOutOfStock}
                              className={`h-[28px] px-1.5 rounded-lg text-[11px] font-black transition active:scale-95 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap ${
                                isOutOfStock
                                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                  : 'bg-[#190c33] hover:bg-[#2a1554] text-amber-300 border border-amber-400/50'
                              }`}
                            >
                              <ShoppingCart className="w-3 h-3 shrink-0" />
                              <span>Add Cart</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenCalculation(item);
                              }}
                              disabled={isOutOfStock}
                              className={`h-[28px] px-1.5 rounded-lg text-[11px] font-black transition active:scale-95 flex items-center justify-center gap-0.5 cursor-pointer whitespace-nowrap ${
                                isOutOfStock
                                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                  : isOverUserLimit
                                  ? 'bg-rose-950/80 text-rose-200 border border-rose-500/50 hover:bg-rose-900/80'
                                  : 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white shadow-sm hover:brightness-110'
                              }`}
                            >
                              <span>{isOverUserLimit ? 'Credit' : 'Buy Goods'}</span>
                              <ChevronRight className="w-3 h-3 shrink-0" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Curated Section 3: Trending - Others are buying */}
                {selectedCategory === 'All' &&
                  !searchQuery.trim() &&
                  trendingProducts.length > 0 && (
                    <div className="space-y-2 pt-3 pb-2">
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <h2
                          className={`text-xs font-black tracking-tight flex items-center gap-1.5 ${
                            isMilk ? 'text-[#3B2818]' : 'text-white'
                          }`}
                        >
                          <Flame className="w-3.5 h-3.5 text-orange-400" />
                          <span>Trending - Others are buying</span>
                        </h2>
                        <span className="text-[10px] font-bold text-orange-300">Popular now</span>
                      </div>
                      <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-none snap-x snap-mandatory">
                        {trendingProducts.map((item) => {
                          const displayWeeks = getMaxDurationForProduct(item.sellPrice, settings);
                          const previewPlan = calculateEasyBuyPlan(item.sellPrice, displayWeeks, settings);
                          const isOutOfStock = item.stock <= 0;
                          const limitStatus = !isGuest
                            ? validateUserRemainingLoanAmount(item.sellPrice, limitUsage)
                            : null;
                          const isOverUserLimit = Boolean(limitStatus && !limitStatus.allowed);
                          const mainImgUrl = getEasyBuyProductMainImage(item) || item.image;
                          return (
                            <div
                              key={`trending-${item.id}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleProductCardClick(item)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleProductCardClick(item);
                                }
                              }}
                              className="w-[162px] h-[270px] shrink-0 snap-start bg-[#23143f] rounded-2xl border border-orange-500/40 overflow-hidden flex flex-col hover:border-orange-300 transition shadow-sm cursor-pointer group text-left"
                            >
                              <div className="relative w-full h-[148px] shrink-0 bg-purple-950/60 overflow-hidden">
                                <img
                                  src={getThumbnailUrl(mainImgUrl)}
                                  alt={item.name}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src =
                                      'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=700&auto=format&fit=crop&q=80';
                                  }}
                                />
                                <div className="absolute top-1.5 left-1.5 pointer-events-none">
                                  <ProductStarBadge price={item.sellPrice} settings={settings} compact />
                                </div>
                                <span className="absolute top-1.5 right-1.5 text-[8px] font-black px-1.5 py-0.5 rounded bg-orange-500/90 text-white uppercase leading-none">
                                  Hot
                                </span>
                                <span
                                  className={`absolute bottom-1.5 left-1.5 text-[8px] font-black px-1.5 py-0.5 rounded uppercase leading-none ${
                                    isOutOfStock
                                      ? 'bg-rose-600/90 text-white'
                                      : 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/40'
                                  }`}
                                >
                                  {isOutOfStock ? 'OUT' : `${item.stock} LEFT`}
                                </span>
                              </div>
                              <div className="h-[122px] p-2 flex flex-col justify-between">
                                <div className="space-y-0.5 min-w-0">
                                  <h3 className="text-[11px] font-bold text-white truncate">
                                    {item.name}
                                  </h3>
                                  <p className="text-[11px] font-black text-white truncate">
                                    ₦{item.sellPrice.toLocaleString()}
                                  </p>
                                  <p className="text-[9.5px] text-emerald-400 font-bold truncate">
                                    Down ₦{previewPlan.downPayment.toLocaleString()} • ₦
                                    {previewPlan.weeklyPayment.toLocaleString()}/wk
                                  </p>
                                </div>
                                <div className="grid grid-cols-2 gap-1 pt-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleAddToCart(item);
                                    }}
                                    disabled={isOutOfStock}
                                    className="h-[26px] rounded-lg text-[10px] font-black bg-[#190c33] hover:bg-[#2a1554] text-amber-300 border border-amber-400/50 disabled:bg-slate-800 disabled:text-slate-500 cursor-pointer"
                                  >
                                    Add
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenCalculation(item);
                                    }}
                                    disabled={isOutOfStock}
                                    className={`h-[26px] rounded-lg text-[10px] font-black cursor-pointer ${
                                      isOutOfStock
                                        ? 'bg-slate-800 text-slate-500'
                                        : isOverUserLimit
                                        ? 'bg-rose-950/80 text-rose-200 border border-rose-500/50'
                                        : 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white'
                                    }`}
                                  >
                                    {isOverUserLimit ? 'Credit' : 'Buy'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
              </>
            )}
          </div>
        ) : (
          /* ================= EASYBUY HISTORY & PAYMENTS TAB ================= */
          <div className="p-3 space-y-3">
            {/* Header info + Live EasyBuy Balance (Monnify ONLY) */}
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0B3B49] border border-teal-500/40 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-xs font-black text-white flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-teal-300" />
                    <span>EasyBuy History &amp; Payments</span>
                  </h2>
                  <p className="text-[10.5px] text-slate-200 mt-0.5">
                    EasyBuy Balance:{' '}
                    <strong className="text-teal-300">
                      ₦{effectiveEasyBuyBalance.toLocaleString('en-NG')}
                    </strong>{' '}
                    <span className="text-[9.5px] text-slate-400">(Monnify Bank Transfer ONLY)</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadData()}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/15 text-white text-[10px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${ordersLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                <div className="p-2 rounded-xl bg-black/25 border border-white/10">
                  <span className="text-slate-300 block text-[9.5px]">Goods Credit Available</span>
                  <span className="font-black text-emerald-300">
                    ₦{(saleCredit?.goodsCreditAvailable ?? limitUsage.remainingLimit).toLocaleString('en-NG')}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-black/25 border border-white/10 text-right">
                  <span className="text-slate-300 block text-[9.5px]">Remaining Goods Payment</span>
                  <span className="font-black text-amber-300">
                    ₦{(saleCredit?.remainingGoodsPayment ?? limitUsage.activeOrdersUsed).toLocaleString('en-NG')}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowMonnifyTransferModal(true)}
                className="w-full py-2.5 px-3 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Building2 className="w-4 h-4" />
                <span>Pay via Bank Transfer (Monnify)</span>
              </button>
            </div>

            {ordersLoading && canonicalLoans.length === 0 && myApplications.length === 0 && (
              <div className="p-8 text-center text-xs text-purple-300 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading your personal EasyBuy orders...</span>
              </div>
            )}

            {/* Active Orders ONLY (Completed orders moved below so count stays accurate) */}
            {activeOrders.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-black text-emerald-400 uppercase tracking-wider">
                  Active Orders &amp; Payments ({activeOrders.length})
                </h3>
                {activeOrders.map((loan) => {
                  const remaining = Number(loan.remainingBalance ?? loan.remainingAmount ?? 0);
                  const sellP = Number(loan.sellPrice || 0);
                  const downP = Number(loan.downPayment || 0);
                  const feeP = Number(loan.interestFee || 0);
                  const wks = Math.max(1, Number(loan.totalWeeks || 1));
                  const formulaWeekly = sellP > 0 ? Math.round((sellP - downP + feeP) / wks) : 0;
                  const weekly =
                    Number(loan.weeklyPayment ?? loan.weeklyAmount ?? 0) > 0
                      ? Number(loan.weeklyPayment ?? loan.weeklyAmount ?? 0)
                      : formulaWeekly;
                  const isOverdue = loan.status === 'overdue' || Number(loan.daysOverdue || 0) > 0;
                  const nextUnpaidItem = Array.isArray(loan.schedule)
                    ? loan.schedule.find((s) => {
                        const rem =
                          s.amount_remaining !== undefined
                            ? Number(s.amount_remaining)
                            : s.paid
                            ? 0
                            : Number(s.amount || 0);
                        return rem > 0;
                      })
                    : undefined;
                  const nextWeekNum = nextUnpaidItem
                    ? Number(nextUnpaidItem.week)
                    : Math.min(wks, loan.paidWeeks + 1);
                  const isLastWeek = nextWeekNum >= wks;
                  const nextUnpaidRemaining = nextUnpaidItem
                    ? Math.max(
                        0,
                        Number(
                          nextUnpaidItem.amount_remaining !== undefined
                            ? nextUnpaidItem.amount_remaining
                            : Number(nextUnpaidItem.amount || 0) - Number(nextUnpaidItem.amount_paid || 0)
                        )
                      )
                    : isLastWeek
                    ? remaining
                    : Math.min(remaining, weekly);
                  const nextPayAmount = Math.min(remaining, Math.max(0, nextUnpaidRemaining));
                  const nextDueDisplay = (() => {
                    if (nextUnpaidItem?.dueDate) {
                      const t = new Date(nextUnpaidItem.dueDate).getTime();
                      if (!Number.isNaN(t)) {
                        return new Date(t).toLocaleDateString('en-US');
                      }
                    }
                    if (loan.nextDueDate) {
                      const t = new Date(loan.nextDueDate).getTime();
                      if (!Number.isNaN(t)) {
                        return new Date(t).toLocaleDateString('en-US');
                      }
                    }
                    return loan.nextDue || 'Next Week';
                  })();
                  const autoDeductInsufficient =
                    settings.autoDeductEnabled && effectiveEasyBuyBalance < nextPayAmount;

                  return (
                    <div
                      key={loan.id}
                      className={`p-3.5 bg-[#23143f] rounded-2xl border space-y-2.5 ${
                        isOverdue ? 'border-rose-500/70' : 'border-emerald-500/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-black text-white block truncate">
                            {loan.productName}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-[9px] font-mono text-purple-300">
                              {sanitizeEasyBuyOrderCode(loan.orderCode || loan.id)}
                            </span>
                            {loan.loanType === 'union' && loan.unionName && (
                              <span className="text-[9px] font-bold text-emerald-300">
                                • Union: {loan.unionName}
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
                            isOverdue
                              ? 'bg-rose-600 text-white border border-rose-400'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          }`}
                        >
                          {isOverdue ? 'OVERDUE' : `ACTIVE ${loan.paidWeeks}/${wks} WKS`}
                        </span>
                      </div>

                      {isOverdue && (
                        <div className="p-2 rounded-xl bg-rose-950/70 border border-rose-500/60 text-[10px] text-rose-200 flex items-center gap-1.5 font-bold">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          <span>
                            OVERDUE ({loan.daysOverdue || 1} day(s) past due) • Amount Due: ₦
                            {nextPayAmount.toLocaleString()}
                          </span>
                        </div>
                      )}

                      {loan.staff_code && (
                        <div className="px-2.5 py-1.5 rounded-xl bg-emerald-950/45 border border-emerald-500/35 text-[10px] text-emerald-200 font-bold flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">
                            Handling Staff: {loan.staff_name || 'EasyBuy Staff'} (
                            {sanitizeEasyBuyOrderCode(loan.staff_code)})
                          </span>
                        </div>
                      )}

                      {/* Auto-Deduct ON/OFF Status Badge on Active Goods Orders (EasyBuy Balance ONLY) */}
                      <div
                        className={`px-2.5 py-1.5 rounded-xl border text-[10px] font-bold flex items-center justify-between gap-2 ${
                          settings.autoDeductEnabled
                            ? 'bg-indigo-950/60 border-indigo-500/40 text-indigo-200'
                            : 'bg-slate-900/70 border-slate-700/60 text-slate-300'
                        }`}
                      >
                        <span className="font-black">
                          {settings.autoDeductEnabled
                            ? 'Auto-Deduct (EasyBuy Balance): ON'
                            : 'Auto-Deduct: OFF'}
                        </span>
                        <span className="text-[9px] text-purple-200">
                          {settings.autoDeductEnabled
                            ? `Next Due: ${nextDueDisplay}`
                            : 'Pay via Monnify below'}
                        </span>
                      </div>

                      {autoDeductInsufficient && (
                        <div className="px-2.5 py-1.5 rounded-xl bg-amber-950/70 border border-amber-500/50 text-[10px] text-amber-200 font-bold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>Insufficient EasyBuy Balance - Please fund via Monnify</span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#1a0f2e] p-2.5 rounded-xl">
                        <div>
                          <span className="text-purple-400 block text-[9px]">Remaining Goods Payment:</span>
                          <span className="font-black text-white">
                            ₦{remaining.toLocaleString()}
                          </span>
                        </div>
                        <div>
                          <span className="text-purple-400 block text-[9px]">Weekly Payment:</span>
                          <span className="font-black text-emerald-400">
                            ₦{weekly.toLocaleString()}
                          </span>
                        </div>
                        <div>
                          <span className="text-purple-400 block text-[9px]">Paid Weeks:</span>
                          <span className="font-bold text-white">
                            {loan.paidWeeks} / {wks} weeks
                          </span>
                        </div>
                        <div>
                          <span className="text-purple-400 block text-[9px]">Next Due Date:</span>
                          <span className={`font-bold ${isOverdue ? 'text-rose-400' : 'text-amber-300'}`}>
                            {nextDueDisplay}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-0.5">
                        <button
                          type="button"
                          disabled={payingOrderId === loan.id}
                          onClick={() => handleRequestRepayment(loan, 'weekly')}
                          className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black transition active:scale-95 flex items-center justify-center gap-1.5 shadow-md shadow-emerald-950/50 cursor-pointer"
                        >
                          {payingOrderId === loan.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CreditCard className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {nextUnpaidItem && Number(nextUnpaidItem.amount_paid || 0) > 0
                              ? `Pay Remaining (Wk ${nextWeekNum}/${wks}) — ₦${nextPayAmount.toLocaleString()}`
                              : `Pay This Week (Wk ${nextWeekNum}/${wks}) — ₦${nextPayAmount.toLocaleString()}`}
                          </span>
                        </button>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={payingOrderId === loan.id}
                            onClick={() => handleRequestRepayment(loan, 'full')}
                            className="py-2 px-2 rounded-xl bg-[#341f5c] hover:bg-[#412773] border border-purple-500/50 disabled:opacity-50 text-purple-100 text-[9.5px] font-black transition cursor-pointer"
                          >
                            Pay Full
                          </button>
                          <button
                            type="button"
                            onClick={() => setScheduleLoan(loan)}
                            className="py-2 px-2 rounded-xl bg-[#1a0f2e] hover:bg-[#2a174a] border border-purple-800/70 text-purple-200 text-[9.5px] font-bold transition inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Calendar className="w-3 h-3 text-purple-400" />
                            <span>Schedule</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setReceiptModalData(buildEasyBuyReceiptFromRecord(loan))}
                            className="py-2 px-2 rounded-xl bg-[#2e0a4f] hover:bg-[#451175] border border-[#FFD700]/60 text-[#FFD700] text-[9.5px] font-black transition inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>Receipt</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Completed Orders */}
            {completedOrders.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-[11px] font-black text-teal-300 uppercase tracking-wider">
                  Completed Orders ({completedOrders.length})
                </h3>
                {completedOrders.map((loan) => {
                  const wks = Math.max(1, Number(loan.totalWeeks || 1));
                  const weekly = Number(loan.weeklyPayment ?? loan.weeklyAmount ?? 0);
                  return (
                    <div
                      key={loan.id}
                      className="p-3.5 bg-[#23143f] rounded-2xl border border-emerald-400/60 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-black text-white block truncate">
                            {loan.productName}
                          </span>
                          <span className="text-[9px] font-mono text-purple-300 block mt-0.5">
                            {sanitizeEasyBuyOrderCode(loan.orderCode || loan.id)}
                          </span>
                        </div>
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 bg-emerald-500/25 text-emerald-300 border border-emerald-400/50">
                          COMPLETED
                        </span>
                      </div>

                      <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-[11px] text-emerald-200 font-bold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>EasyBuy Completed 🎉 • Star progress &amp; Goods Credit restored!</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#1a0f2e] p-2.5 rounded-xl">
                        <div>
                          <span className="text-purple-400 block text-[9px]">Remaining Goods Payment:</span>
                          <span className="font-black text-white">₦0</span>
                        </div>
                        <div>
                          <span className="text-purple-400 block text-[9px]">Weekly Payment:</span>
                          <span className="font-black text-emerald-400">₦{weekly.toLocaleString()}</span>
                        </div>
                        <div>
                          <span className="text-purple-400 block text-[9px]">Paid Weeks:</span>
                          <span className="font-bold text-white">
                            {loan.paidWeeks} / {wks} weeks
                          </span>
                        </div>
                        <div>
                          <span className="text-purple-400 block text-[9px]">Next Due Date:</span>
                          <span className="font-bold text-emerald-300">Paid in Full</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setScheduleLoan(loan)}
                          className="py-2 px-3 rounded-xl bg-[#1a0f2e] hover:bg-[#2a174a] border border-emerald-700/50 text-emerald-300 text-[10px] font-bold transition inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Calendar className="w-3 h-3" />
                          <span>Payment Schedule</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptModalData(buildEasyBuyReceiptFromRecord(loan))}
                          className="py-2 px-3 rounded-xl bg-[#2e0a4f] hover:bg-[#451175] border border-[#FFD700]/60 text-[#FFD700] text-[10px] font-black transition inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>View Receipt</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Submitted Applications */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-black text-purple-300 uppercase tracking-wider">
                Submitted Applications ({myApplications.length})
              </h3>
              {!ordersLoading && myApplications.length === 0 && canonicalLoans.length === 0 ? (
                <div className="p-6 text-center bg-[#23143f]/60 rounded-2xl border border-purple-900/40">
                  <Package className="w-8 h-8 text-purple-400 mx-auto mb-2 opacity-50" />
                  <p className="text-xs font-bold text-purple-200">
                    You do not have any EasyBuy orders yet
                  </p>
                  <p className="text-[10px] text-purple-400 mt-1">
                    Only orders belonging to your account ({userUid}) appear here.
                  </p>
                  <button
                    type="button"
                    onClick={() => setViewMode('browse')}
                    className="mt-3 px-4 py-1.5 rounded-xl bg-[#7B57FF] text-white text-[11px] font-bold"
                  >
                    Browse Shop Products
                  </button>
                </div>
              ) : (
                myApplications.map((app) => {
                  const isPending = app.status === 'pending' || app.status === 'pending_admin';
                  return (
                    <div
                      key={app.id}
                      className="p-3 bg-[#23143f] rounded-2xl border border-purple-800/40 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-white block truncate">
                            {app.productName}
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-950 text-purple-200 border border-purple-800/50">
                              {app.loanType === 'union'
                                ? `Group Buy: ${app.unionName || 'Group'}`
                                : 'Personal EasyBuy'}
                            </span>
                            <span className="text-[9px] font-bold text-amber-300">
                              {app.weeksDuration || 4} Weeks Plan
                            </span>
                            {app.downPaymentPaid ? (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-600/40">
                                Deposit Paid
                              </span>
                            ) : isPending ? (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-500/40">
                                NOT YET DEDUCTED
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <span
                          className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
                            app.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : app.status === 'rejected'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {isPending
                            ? 'PENDING ADMIN'
                            : app.status === 'approved'
                            ? 'APPROVED'
                            : 'REJECTED'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-purple-300">
                        <span>ID: {app.appCode || app.id}</span>
                        <span>{new Date(app.createdAt).toLocaleDateString()}</span>
                      </div>
                      {app.staff_code && (
                        <div className="px-2.5 py-1.5 rounded-xl bg-emerald-950/45 border border-emerald-500/35 text-[10px] text-emerald-200 font-bold flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="truncate">
                            Handling Staff: {app.staff_name || 'EasyBuy Staff'} ({app.staff_code})
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-purple-900/40">
                        <span className="text-purple-300 leading-snug">
                          First Deposit ({app.downPercent ?? settings.downPercent}%):{' '}
                          <strong className="text-white">
                            ₦{(app.downPaymentAmount ?? app.downAmount).toLocaleString()}
                          </strong>
                          {!app.downPaymentPaid && isPending && (
                            <span className="block text-[10px] font-bold text-amber-300">
                              NOT YET DEDUCTED — Waiting Admin Approval
                            </span>
                          )}
                        </span>
                        <span className="font-black text-emerald-400 shrink-0">
                          ₦{app.weeklyAmount.toLocaleString()}/wk
                        </span>
                      </div>
                      {app.status === 'approved' && (
                        <button
                          type="button"
                          onClick={() => setReceiptModalData(buildEasyBuyReceiptFromRecord(app))}
                          className="w-full py-2 rounded-xl bg-[#2e0a4f] hover:bg-[#451175] border border-[#FFD700]/60 text-[#FFD700] text-[10px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>
                            View EasyBuy Receipt{app.receiptNo ? ` (${app.receiptNo})` : ''}
                          </span>
                        </button>
                      )}
                      {app.status === 'rejected' && (
                        <div className="p-2 rounded-xl bg-rose-950/50 border border-rose-700/40 text-[10px] text-rose-200">
                          <strong>Rejected:</strong> {app.rejectionReason || 'Not approved'}
                          {app.refunded && (
                            <span className="block text-emerald-300 font-bold mt-0.5">
                              ✓ Down Payment ₦{(app.downPaymentAmount ?? app.downAmount).toLocaleString()} refunded to your EasyBuy Balance.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </main>

      {/* ================= CALCULATION & APPLICATION MODAL ================= */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-[#1a0f2e] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Header */}
            <div className="px-4 py-3 bg-[#130924] border-b border-purple-800/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-purple-300" />
                <h3 className="text-xs font-black text-white">
                  {selectedActiveUnion ? 'Union EasyBuy Application' : 'EasyBuy Calculator & Apply'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center text-purple-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 overflow-y-auto space-y-3.5 scrollbar-none">
              {submitSuccessApp ? (
                /* Success Screen */
                <div className="text-center py-4 space-y-3">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <h4 className="text-sm font-black text-white">
                    Application Submitted!
                  </h4>
                  <p className="text-xs text-emerald-200 leading-relaxed font-semibold">
                    Application Submitted - Pending Admin Approval. ₦{(submitSuccessApp.downPaymentAmount ?? submitSuccessApp.downAmount).toLocaleString()} ({submitSuccessApp.downPercent ?? settings.downPercent}% Down Payment) will be deducted from your EasyBuy Balance (Monnify Bank Transfer) ONLY after Admin Approves.
                  </p>
                  <div className="p-3 bg-[#251545] rounded-2xl border border-purple-800/50 text-left text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-purple-400">Application ID:</span>
                      <span className="font-bold text-white">
                        {submitSuccessApp.appCode || submitSuccessApp.id}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-purple-400">Duration:</span>
                      <span className="font-bold text-amber-300">
                        {submitSuccessApp.weeksDuration} Weeks
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-purple-400">
                        Down Payment ({submitSuccessApp.downPercent ?? settings.downPercent}% — On Approve):
                      </span>
                      <span className="font-bold text-amber-300">
                        ₦{(submitSuccessApp.downPaymentAmount ?? submitSuccessApp.downAmount).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-purple-400">
                        Weekly Payment ({submitSuccessApp.weeksDuration} Weeks):
                      </span>
                      <span className="font-bold text-white">
                        ₦{submitSuccessApp.weeklyAmount.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProduct(null);
                      setViewMode('my_loans');
                    }}
                    className="w-full py-2.5 rounded-xl bg-[#7B57FF] text-white text-xs font-black"
                  >
                    View EasyBuy History &amp; Payments
                  </button>
                </div>
              ) : (
                <>
                  {/* Wallet 2 Banner: EasyBuy Balance (Monnify Bank Transfer ONLY — NEVER Main Balance) */}
                  {!isGuest && (
                    <div className="p-2.5 rounded-2xl bg-gradient-to-r from-[#0F172A] to-[#0B3B49] border border-teal-500/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-teal-300 flex items-center gap-1">
                          <Wallet className="w-3.5 h-3.5" />
                          Paying from: EasyBuy Balance (Monnify)
                        </span>
                        <p className="text-sm font-black text-white mt-0.5">
                          EasyBuy Balance: ₦{effectiveEasyBuyBalance.toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMonnifyTransferModal(true)}
                        className="px-2.5 py-1.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 text-[10px] font-black shrink-0 cursor-pointer"
                      >
                        Monnify Transfer
                      </button>
                    </div>
                  )}

                  {/* Product / Cart Items Header with Required Star Badge */}
                  {checkoutCartItems && checkoutCartItems.length > 0 ? (
                    <div className="bg-[#251545] p-3 rounded-2xl border border-amber-400/50 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase text-amber-300 flex items-center gap-1">
                          <ShoppingCart className="w-3.5 h-3.5" />
                          Multi-Product EasyBuy Cart ({checkoutCartItems.reduce((s, i) => s + i.qty, 0)} items)
                        </span>
                        <span className="text-xs font-black text-white font-mono">
                          ₦{selectedProduct.sellPrice.toLocaleString()}
                        </span>
                      </div>
                      <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                        {checkoutCartItems.map((ci) => (
                          <div
                            key={String(ci.productId)}
                            className="flex items-center justify-between gap-2 text-[10px] bg-[#1a0f2e] px-2 py-1 rounded-lg"
                          >
                            <span className="text-purple-100 truncate">
                              {ci.name} <strong className="text-amber-300">×{ci.qty}</strong>
                            </span>
                            <span className="font-mono font-bold text-white shrink-0">
                              ₦{(ci.price * ci.qty).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 bg-[#251545] p-2.5 rounded-2xl border border-purple-800/50">
                      <img
                        src={getThumbnailUrl(selectedProduct.image)}
                        alt={selectedProduct.name}
                        loading="lazy"
                        decoding="async"
                        className="w-14 h-14 object-cover rounded-xl shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <h4 className="text-xs font-bold text-white truncate">
                          {selectedProduct.name}
                        </h4>
                        <p className="text-xs font-black text-amber-300">
                          ₦{selectedProduct.sellPrice.toLocaleString()}
                        </p>
                        <ProductStarBadge price={selectedProduct.sellPrice} settings={settings} />
                      </div>
                    </div>
                  )}

                  {/* Active Union Indicator */}
                  {selectedActiveUnion && (
                    <div className="px-3 py-2 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-between text-[11px]">
                      <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5" />
                        Union: {selectedActiveUnion.name}
                      </span>
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                        Active
                      </span>
                    </div>
                  )}

                  {/* Goods Credit Check */}
                  {!isGuest && userLoanLimit && (
                    <div className="p-2.5 rounded-2xl bg-[#120822] border border-purple-800/60 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] flex-wrap gap-1">
                        <span className="text-purple-300 font-bold flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 text-[#FFD700] fill-[#FFD700]" />
                          {userStars} {userStars === 1 ? 'Star' : 'Stars'} • Goods Credit: ₦
                          {limitUsage.maxLimit.toLocaleString('en-NG')}
                        </span>
                        <span
                          className={`font-black ${
                            limitUsage.eligible && limitUsage.remainingLimit > 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {limitUsage.eligible
                            ? `Taken: ₦${limitUsage.usedLimit.toLocaleString('en-NG')} • Avail: ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}`
                            : 'Not Eligible (1 Star)'}
                        </span>
                      </div>

                      {selectedProductLimitCheck && !selectedProductLimitCheck.allowed && (
                        <div className="p-2.5 rounded-xl bg-rose-950/85 border border-rose-500 text-rose-100 text-[11px] font-bold flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                          <span>{selectedProductLimitCheck.reason}</span>
                        </div>
                      )}

                      {selectedProductLimitCheck && selectedProductLimitCheck.allowed && (
                        <div className="p-2 rounded-xl bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-[10.5px] font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                          <span>
                            Within your Goods Credit — ₦
                            {selectedProduct.sellPrice.toLocaleString('en-NG')} / ₦
                            {limitUsage.remainingLimit.toLocaleString('en-NG')} you can still buy ✅
                          </span>
                        </div>
                      )}

                      {selectedProductBadge?.adminApprovalRequired &&
                        selectedProductLimitCheck?.allowed && (
                          <div className="p-2 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[10px] font-bold">
                            Note: Products above ₦600,000 require 5 Stars + Extra Admin Approval.
                          </div>
                        )}
                    </div>
                  )}

                  {/* Star-Controlled Installment Duration Selector */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-black text-white flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-purple-400" />
                        <span>
                          {!isGuest
                            ? `Installment Duration (${userStars} ${userStars === 1 ? 'Star' : 'Stars'}) *`
                            : 'Installment Duration *'}
                        </span>
                      </label>
                      {!isGuest && userStars >= 2 && (
                        <span className="text-[10px] font-bold text-emerald-300">
                          {allowedDurationsForUser.length}{' '}
                          {allowedDurationsForUser.length === 1 ? 'Option' : 'Options'} Allowed
                        </span>
                      )}
                    </div>

                    {!isGuest && userStars < 2 ? (
                      <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/50 text-[11px] font-bold text-rose-200 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>Not Eligible - Minimum 2 Stars Required</span>
                      </div>
                    ) : allowedDurationsForUser.length === 0 ? (
                      <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-300">
                        No installment durations are currently enabled for your star level.
                      </div>
                    ) : (
                      <div
                        className={`grid gap-1.5 ${
                          allowedDurationsForUser.length === 1
                            ? 'grid-cols-1'
                            : allowedDurationsForUser.length === 2
                            ? 'grid-cols-2'
                            : 'grid-cols-3'
                        }`}
                      >
                        {allowedDurationsForUser.map((dur) => {
                          const planPreview = calculateEasyBuyPlan(
                            selectedProduct.sellPrice,
                            dur.weeks,
                            settings
                          );
                          const isSelected = selectedWeeks === dur.weeks;
                          return (
                            <button
                              key={dur.weeks}
                              type="button"
                              onClick={() => {
                                setSelectedWeeks(dur.weeks);
                                setFormError(null);
                              }}
                              className={`p-2.5 rounded-xl border text-left transition active:scale-95 ${
                                isSelected
                                  ? 'bg-[#7B57FF]/30 border-[#AF2EBF] ring-1 ring-[#AF2EBF] text-white'
                                  : 'bg-[#251545] border-purple-800/60 text-purple-200 hover:border-purple-500'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[11px] font-black">{dur.weeks} Weeks</span>
                                {isSelected && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                )}
                              </div>
                              <p className="text-[10px] font-black text-emerald-400 mt-0.5">
                                ₦{planPreview.weeklyPayment.toLocaleString()}/wk
                              </p>
                              <p className="text-[9px] text-purple-300">
                                {dur.interestPercent === 0
                                  ? '0% Service Fee'
                                  : `+${dur.interestPercent}% Fee`}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Live Breakdown Box */}
                  {selectedPlan ? (
                    <div className="bg-[#120822] rounded-2xl border border-purple-700/60 p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs pb-1.5 border-b border-purple-900/50">
                        <span className="text-purple-300">Full Goods Price:</span>
                        <span className="font-black text-white">
                          ₦{selectedPlan.sellPrice.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs pb-1.5 border-b border-purple-900/50">
                        <span className="text-purple-200 font-bold">
                          Pay {selectedPlan.downPercent}% Down Payment via Bank Transfer:
                        </span>
                        <span className="font-black text-amber-300">
                          ₦{selectedPlan.downPayment.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs pb-1.5 border-b border-purple-900/50">
                        <span className="text-purple-300">Balance: Pay Small Small Weekly via Bank Transfer:</span>
                        <span className="font-bold text-white">
                          ₦{selectedPlan.principalBalance.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs pb-1.5 border-b border-purple-900/50">
                        <span className="text-purple-300">
                          Service Fee ({selectedPlan.interestPercent}%):
                        </span>
                        <span className="font-bold text-amber-300">
                          ₦{selectedPlan.interestFee.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <span className="text-emerald-400 font-black">
                          Per Week ({selectedPlan.weeks} Weeks):
                        </span>
                        <span className="font-black text-emerald-400 text-sm">
                          ₦{selectedPlan.weeklyPayment.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 rounded-2xl bg-[#120822] border border-dashed border-purple-700/60 text-center text-[11px] text-purple-300">
                      {!isGuest && userStars < 2
                        ? 'Not Eligible - Minimum 2 Stars Required to unlock EasyBuy installment plans.'
                        : 'Select an allowed duration above to preview your Pay Small Small weekly plan.'}
                    </div>
                  )}

                  {/* Application Form (Requires Login) */}
                  {isGuest ? (
                    <div className="p-4 rounded-2xl bg-[#251545] border border-purple-700/60 text-center space-y-3">
                      <Lock className="w-7 h-7 text-amber-400 mx-auto" />
                      <div className="space-y-1">
                        <h4 className="text-xs font-black text-white">Login Required to Apply</h4>
                        <p className="text-[11px] text-purple-200 leading-relaxed">
                          Sign in or create a free Naznet account to submit your EasyBuy installment
                          application.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProduct(null);
                          savePostLoginRedirect(
                            'easybuy',
                            'Sign in or Register to apply for EasyBuy weekly installment plans.'
                          );
                          navigateTo('auth');
                        }}
                        className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white font-black text-xs shadow-lg shadow-purple-900/50 hover:brightness-110 active:scale-95 transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>Sign In / Register to Apply</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleApplySubmit} className="space-y-3">
                      {/* 1. REQUIRED STAFF CODE FIELD (TOP OF FORM, BEFORE FULL NAME) */}
                      <div className="p-3 rounded-2xl bg-[#160b2e] border border-purple-700/70 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-[11px] font-black text-white flex items-center gap-1">
                            <span>Staff Code *</span>
                          </label>
                          {staffLookupStatus === 'checking' && (
                            <span className="text-[10px] font-bold text-purple-300 flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Checking...
                            </span>
                          )}
                          {staffLookupStatus === 'valid' && verifiedStaff && (
                            <span className="text-[10px] font-black text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              Verified
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={staffCodeInput}
                          onChange={(e) => {
                            setStaffCodeInput(e.target.value.toUpperCase());
                            setFormError(null);
                          }}
                          placeholder="e.g EB-COL-008-1123"
                          className={`w-full bg-[#251545] border rounded-xl px-3 py-2 text-xs font-mono font-bold text-white placeholder-purple-400/50 focus:outline-none uppercase ${
                            staffLookupStatus === 'valid'
                              ? 'border-emerald-500/80'
                              : staffLookupStatus === 'invalid' || staffLookupError
                              ? 'border-rose-500'
                              : 'border-purple-800/80 focus:border-purple-500'
                          }`}
                        />
                        <p className="text-[10px] text-purple-300 leading-snug">
                          Enter Code of Staff handling you (Required)
                        </p>

                        {staffLookupStatus === 'valid' && verifiedStaff && (
                          <div className="p-2 rounded-xl bg-emerald-950/75 border border-emerald-500/50 text-emerald-200 text-[11px] font-bold flex items-start gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            <span>
                              Staff: {verifiedStaff.name} ({verifiedStaff.personalCode}) -{' '}
                              {verifiedStaff.roleTitle}
                            </span>
                          </div>
                        )}

                        {staffLookupError && (
                          <div className="p-2 rounded-xl bg-rose-950/80 border border-rose-500/60 text-rose-200 text-[10.5px] font-bold flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                            <span>{staffLookupError}</span>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-purple-200">Full Name *</label>
                        <input
                          type="text"
                          value={applicantName}
                          onChange={(e) => setApplicantName(e.target.value)}
                          placeholder="e.g. Aliyu Muhammad"
                          className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-3 py-2 text-xs text-white placeholder-purple-400/50 focus:outline-none focus:border-purple-500"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-purple-200">
                            Phone Number *
                          </label>
                          <input
                            type="tel"
                            value={applicantPhone}
                            onChange={(e) => setApplicantPhone(e.target.value)}
                            placeholder="08166874297"
                            className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-3 py-2 text-xs text-white placeholder-purple-400/50 focus:outline-none focus:border-purple-500"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-purple-200">
                            NIN Number *
                          </label>
                          <input
                            type="text"
                            value={ninNumber}
                            onChange={(e) => setNinNumber(e.target.value)}
                            placeholder="11 digits NIN"
                            className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-3 py-2 text-xs text-white placeholder-purple-400/50 focus:outline-none focus:border-purple-500"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-bold text-purple-200">
                          Home Address *
                        </label>
                        <input
                          type="text"
                          value={homeAddress}
                          onChange={(e) => setHomeAddress(e.target.value)}
                          placeholder="House No, Street, City (e.g. No 14 Fagge, Kano)"
                          className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-3 py-2 text-xs text-white placeholder-purple-400/50 focus:outline-none focus:border-purple-500"
                        />
                      </div>

                      {/* Guarantor Details */}
                      <div className="p-2.5 rounded-2xl bg-[#150a2b] border border-purple-900/60 space-y-2">
                        <span className="text-[10px] font-black uppercase text-amber-400 tracking-wider block">
                          GUARANTOR INFORMATION
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={guarantorName}
                            onChange={(e) => setGuarantorName(e.target.value)}
                            placeholder="Guarantor Name"
                            className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-purple-400/50 focus:outline-none"
                          />
                          <input
                            type="tel"
                            value={guarantorPhone}
                            onChange={(e) => setGuarantorPhone(e.target.value)}
                            placeholder="Guarantor Phone"
                            className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-2.5 py-1.5 text-xs text-white placeholder-purple-400/50 focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* Friendly Reminder Box */}
                      <div className="p-3 rounded-2xl bg-amber-500/12 border border-amber-400/45 space-y-1">
                        <p className="text-[11px] font-black text-amber-300">
                          ⚠️ EasyBuy Sale Credit Notice
                        </p>
                        <p className="text-[10.5px] text-amber-100/95 leading-relaxed">
                          EasyBuy is Installment Sale of Goods Only. No Cash Loan. Pay via Bank Transfer Only. If you expect a delay before any weekly payment date, please inform your handling staff early.
                        </p>
                      </div>

                      {/* Terms & Conditions Checkbox + Read Terms Modal Trigger */}
                      <div className="p-2.5 rounded-xl bg-purple-950/50 border border-purple-800/60 space-y-1.5">
                        <div className="flex items-start gap-2">
                          <input
                            id="easybuy-terms-checkbox"
                            type="checkbox"
                            checked={agreedTerms}
                            onChange={(e) => {
                              setAgreedTerms(e.target.checked);
                              if (e.target.checked) setFormError(null);
                            }}
                            className="mt-0.5 rounded text-purple-600 focus:ring-0 cursor-pointer"
                          />
                          <div className="text-[10.5px] text-purple-100 leading-snug flex-1">
                            <label htmlFor="easybuy-terms-checkbox" className="cursor-pointer">
                              I have read and agree to EasyBuy Terms &amp; Conditions
                            </label>{' '}
                            <button
                              type="button"
                              onClick={() => setTermsModalOpen(true)}
                              className="inline-flex items-center font-black text-amber-300 hover:text-amber-200 underline underline-offset-2 ml-0.5 cursor-pointer"
                            >
                              Read Terms →
                            </button>
                          </div>
                        </div>
                        {!agreedTerms && (
                          <p className="text-[10px] font-bold text-rose-300 pl-5">
                            You must agree to EasyBuy Terms &amp; Conditions to continue
                          </p>
                        )}
                      </div>

                      {formError && (
                        <div className="p-2.5 bg-rose-950/80 border border-rose-500/60 rounded-xl text-rose-200 text-[11px] flex items-start gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                          <span>{formError}</span>
                        </div>
                      )}

                      {selectedPlan && (
                        <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-[10px] text-amber-200 leading-snug">
                          <strong>Pay {selectedPlan.downPercent}% Down Payment via Bank Transfer:</strong> ₦
                          {selectedPlan.downPayment.toLocaleString()} will be deducted from your{' '}
                          <strong>EasyBuy Balance (Monnify) ONLY after Admin Approves</strong>. Naznet Balance is never used.
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={
                          isSubmitting ||
                          !agreedTerms ||
                          userStars < 2 ||
                          Boolean(selectedProductLimitCheck && !selectedProductLimitCheck.allowed) ||
                          !selectedWeeks
                        }
                        className={`w-full py-3 rounded-2xl font-black text-xs shadow-lg transition flex items-center justify-center gap-2 ${
                          userStars < 2 ||
                          Boolean(selectedProductLimitCheck && !selectedProductLimitCheck.allowed)
                            ? 'bg-rose-950/80 text-rose-300 border border-rose-500/50 cursor-not-allowed'
                            : !selectedWeeks || !agreedTerms
                            ? 'bg-slate-800 text-slate-400 cursor-not-allowed'
                            : 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white shadow-purple-900/50 hover:brightness-110 active:scale-95 cursor-pointer'
                        }`}
                      >
                        {isSubmitting ? (
                          <span>Verifying Staff Code...</span>
                        ) : userStars < 2 ? (
                          <span>Not Eligible - Minimum 2 Stars Required</span>
                        ) : selectedProductLimitCheck && !selectedProductLimitCheck.allowed ? (
                          <span>
                            {limitUsage.remainingLimit <= 0
                              ? `Goods Credit Full — Pay Toward ₦${limitUsage.usedLimit.toLocaleString('en-NG')} Remaining Goods Payment`
                              : `Can Still Buy Goods Worth ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}`}
                          </span>
                        ) : !selectedWeeks ? (
                          <span>Select Duration Above First</span>
                        ) : !agreedTerms ? (
                          <span>Tick Terms &amp; Conditions First</span>
                        ) : (
                          <>
                            <span>
                              Apply for EasyBuy ({selectedWeeks} Wks • ₦
                              {selectedPlan?.downPayment.toLocaleString()} Down)
                            </span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </form>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= EASYBUY TERMS & CONDITIONS MODAL ================= */}
      <EasyBuyTermsModal
        open={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
        onAgree={() => {
          setAgreedTerms(true);
          setFormError(null);
        }}
      />

      {/* ================= MONNIFY BANK TRANSFER MODAL (EASYBUY BALANCE ONLY) ================= */}
      {(insufficientModal || showMonnifyTransferModal) && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#0F172A] border-2 border-teal-400/70 rounded-3xl p-5 space-y-4 shadow-2xl text-white">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-teal-500/20 border border-teal-400/50 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5 text-teal-300" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-white">
                    {insufficientModal ? insufficientModal.title : 'Pay via Bank Transfer (Monnify)'}
                  </h3>
                  <p className="text-[11px] text-teal-200 mt-0.5 leading-snug">
                    EasyBuy Balance ONLY • Naznet Balance (Paystack) is NEVER touched.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInsufficientModal(null);
                  setShowMonnifyTransferModal(false);
                }}
                className="p-1.5 rounded-lg bg-white/10 text-slate-300 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {insufficientModal && (
              <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-100 leading-relaxed">
                You need{' '}
                <strong className="text-white">
                  ₦{insufficientModal.required.toLocaleString()}
                </strong>{' '}
                for {insufficientModal.label}. Your EasyBuy Balance is{' '}
                <strong className="text-amber-300">
                  ₦{insufficientModal.currentBalance.toLocaleString()}
                </strong>
                . Transfer into your Monnify EasyBuy Reserved Account below.
              </div>
            )}

            <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-white/10 space-y-2 text-xs">
              {monnifyAccount && monnifyAccount.accountNumber ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Bank Name:</span>
                    <span className="font-bold text-white">{monnifyAccount.bankName}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Account Number:</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-black text-teal-300 tracking-wider">
                        {monnifyAccount.accountNumber}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyMonnifyAccount}
                        className="px-2 py-1 rounded-lg bg-teal-500/20 border border-teal-400/40 text-teal-200 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedMonnifyAcct ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Account Name:</span>
                    <span className="font-semibold text-slate-200 truncate max-w-[190px]">
                      {monnifyAccount.accountName}
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-center space-y-2 py-1">
                  <p className="text-slate-300 text-[11px] leading-relaxed">
                    {monnifyAccount?.error ||
                      'Generate your dedicated Monnify EasyBuy Reserved Account to pay via Bank Transfer.'}
                  </p>
                  <button
                    type="button"
                    disabled={isProvisioningMonnify}
                    onClick={handleProvisionMonnifyAccount}
                    className="px-3 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isProvisioningMonnify ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Building2 className="w-3.5 h-3.5" />
                    )}
                    <span>Generate Monnify Account</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isVerifyingMonnify}
                onClick={handleVerifyMonnifyTransfer}
                className="py-2.5 px-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-[11px] font-black inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                {isVerifyingMonnify ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Verify Transfer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInsufficientModal(null);
                  setShowMonnifyTransferModal(false);
                }}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= CONFIRM EASYBUY PAYMENT MODAL ================= */}
      {confirmPayModal && (
        <div className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#1a0f2e] border border-emerald-500/60 rounded-3xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-400" />
                <span>Confirm EasyBuy Payment</span>
              </h3>
              <button
                type="button"
                onClick={() => setConfirmPayModal(null)}
                className="p-1.5 rounded-lg bg-purple-950 text-purple-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-2xl bg-[#120822] border border-purple-800/60 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-purple-300">Product:</span>
                <span className="font-bold text-white truncate max-w-[180px]">
                  {confirmPayModal.loan.productName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-purple-300">Payment Type:</span>
                <span className="font-bold text-amber-300">
                  {confirmPayModal.mode === 'full'
                    ? 'Full Remaining Goods Payment'
                    : `Week ${Math.min(
                        confirmPayModal.loan.totalWeeks,
                        confirmPayModal.loan.paidWeeks + 1
                      )}/${confirmPayModal.loan.totalWeeks}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-purple-300">Amount to Deduct:</span>
                <span className="font-black text-emerald-400 text-sm">
                  ₦{confirmPayModal.amount.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-purple-900/60">
                <span className="text-purple-300">Paying From:</span>
                <span className="font-bold text-teal-300">
                  EasyBuy Balance (₦{effectiveEasyBuyBalance.toLocaleString()})
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={Boolean(payingOrderId)}
                onClick={() => setConfirmPayModal(null)}
                className="py-2.5 rounded-xl bg-purple-950 border border-purple-700/60 text-purple-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(payingOrderId)}
                onClick={handleConfirmRepayment}
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {payingOrderId ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Pay ₦{confirmPayModal.amount.toLocaleString()}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= VIEW PAYMENT SCHEDULE MODAL ================= */}
      {scheduleLoan && (
        <div className="fixed inset-0 z-[65] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-sm bg-[#1a0f2e] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#130924] border-b border-purple-800/50 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black text-white">Weekly Installment Schedule</h3>
                <p className="text-[10px] text-purple-300 truncate max-w-[230px]">
                  {scheduleLoan.productName} ({scheduleLoan.paidWeeks}/{scheduleLoan.totalWeeks} Paid)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScheduleLoan(null)}
                className="w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center text-purple-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2 scrollbar-none">
              {(scheduleLoan.schedule && scheduleLoan.schedule.length > 0
                ? scheduleLoan.schedule
                : Array.from({ length: scheduleLoan.totalWeeks }).map((_, idx) => {
                    const baseAmt = Number(scheduleLoan.weeklyPayment || scheduleLoan.weeklyAmount || 0);
                    const isPaid = idx < scheduleLoan.paidWeeks;
                    return {
                      week: idx + 1,
                      amount: baseAmt,
                      amount_paid: isPaid ? baseAmt : 0,
                      amount_remaining: isPaid ? 0 : baseAmt,
                      status: isPaid ? ('PAID' as const) : ('UNPAID' as const),
                      dueDate: new Date(
                        (Date.parse(scheduleLoan.approvedDate || scheduleLoan.startDate) || Date.now()) +
                          (idx + 1) * 7 * 24 * 60 * 60 * 1000
                      ).toISOString(),
                      paid: isPaid,
                      paidAt: undefined as string | undefined,
                      lastPaidAt: undefined as string | undefined,
                    };
                  })
              ).map((item) => {
                const amt = Math.max(0, Math.round(Number(item.amount || 0)));
                const amtPaid =
                  item.amount_paid !== undefined
                    ? Math.min(amt, Math.max(0, Math.round(Number(item.amount_paid || 0))))
                    : item.paid
                    ? amt
                    : 0;
                const amtRemaining =
                  item.amount_remaining !== undefined
                    ? Math.max(0, Math.round(Number(item.amount_remaining || 0)))
                    : Math.max(0, amt - amtPaid);
                const isPaid = Boolean(item.paid) || amtRemaining <= 0;
                const isPartial = !isPaid && amtPaid > 0;
                const isItemOverdue = !isPaid && Date.now() > Date.parse(item.dueDate);
                return (
                  <div
                    key={item.week}
                    className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
                      isPaid
                        ? 'bg-emerald-950/30 border-emerald-500/40'
                        : isPartial && isItemOverdue
                        ? 'bg-rose-950/40 border-amber-500/60'
                        : isPartial
                        ? 'bg-amber-950/35 border-amber-500/50'
                        : isItemOverdue
                        ? 'bg-rose-950/40 border-rose-500/50'
                        : 'bg-[#23143f] border-purple-800/50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-white">
                        Week {item.week} — ₦{amt.toLocaleString()}
                      </p>
                      {isPartial ? (
                        <p className="text-[10px] font-bold text-amber-200 mt-0.5">
                          Paid ₦{amtPaid.toLocaleString()}, Remaining ₦{amtRemaining.toLocaleString()}
                          {isItemOverdue ? (
                            <span className="text-rose-300 font-black"> OVERDUE</span>
                          ) : null}
                        </p>
                      ) : null}
                      <p className="text-[10px] text-purple-300">
                        Due: {new Date(item.dueDate).toLocaleDateString()}
                        {isPaid && item.paidAt
                          ? ` • Paid ${new Date(item.paidAt).toLocaleDateString()}`
                          : isPartial && item.lastPaidAt
                          ? ` • Last paid ${new Date(item.lastPaidAt).toLocaleDateString()}`
                          : ''}
                      </p>
                    </div>
                    {isPaid ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[9px] font-black text-emerald-300 inline-flex items-center gap-1 shrink-0">
                        <CheckCircle2 className="w-3 h-3" />
                        PAID
                      </span>
                    ) : isPartial ? (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[9px] font-black inline-flex items-center gap-1 shrink-0 ${
                          isItemOverdue
                            ? 'bg-rose-600/90 border-amber-400/70 text-white'
                            : 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        PARTIALLY PAID
                      </span>
                    ) : isItemOverdue ? (
                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-[9px] font-black text-white inline-flex items-center gap-1 shrink-0">
                        <AlertTriangle className="w-3 h-3" />
                        OVERDUE
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-[9px] font-black text-amber-300 inline-flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        UNPAID
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= EASYBUY MULTI-PRODUCT CART MODAL ================= */}
      {cartModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-sm bg-[#1a0f2e] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#130924] border-b border-purple-800/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-amber-400" />
                <div>
                  <h3 className="text-xs font-black text-white">
                    EasyBuy Goods Cart ({cartItemCount})
                  </h3>
                  <p className="text-[10px] text-purple-300">
                    Combine multiple products into 1 EasyBuy installment plan
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCartModalOpen(false)}
                className="w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center text-purple-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 scrollbar-none">
              {/* Live Goods Credit Check Banner */}
              {!isGuest && userLoanLimit && (
                userStars < 2 || !limitUsage.eligible ? (
                  <div className="p-3 rounded-2xl bg-rose-950/85 border border-rose-500 text-rose-100 text-[11px] font-black flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>Not Eligible — Minimum 2 Stars Required to buy goods with EasyBuy.</span>
                  </div>
                ) : limitUsage.remainingLimit <= 0 ? (
                  <div className="p-3 rounded-2xl bg-rose-950/85 border border-rose-500 text-rose-100 text-[11px] font-black flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      Goods Credit Full - Make an EasyBuy Payment via Monnify Bank Transfer toward your ₦{limitUsage.usedLimit.toLocaleString('en-NG')} Remaining Goods Payment to free more Goods Credit.
                    </span>
                  </div>
                ) : cartTotal > limitUsage.remainingLimit ? (
                  <div className="p-3 rounded-2xl bg-rose-950/85 border border-rose-500 text-rose-100 text-[11px] font-black flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>
                      You can still buy goods worth ₦{limitUsage.remainingLimit.toLocaleString('en-NG')}.
                      Your Goods Credit ₦{limitUsage.maxLimit.toLocaleString('en-NG')} has ₦
                      {limitUsage.usedLimit.toLocaleString('en-NG')} Goods Taken
                      {limitUsage.usedBreakdownText ? ` ${limitUsage.usedBreakdownText}` : ''}.
                    </span>
                  </div>
                ) : cartItems.length > 0 ? (
                  <div className="p-3 rounded-2xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-200 text-[11px] font-black flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      Within your Goods Credit — ₦{cartTotal.toLocaleString('en-NG')} / ₦
                      {limitUsage.remainingLimit.toLocaleString('en-NG')} you can still buy ✅
                    </span>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-2xl bg-[#120822] border border-purple-800/60 text-[10.5px] font-bold text-purple-200 flex items-center justify-between gap-2">
                    <span>
                      Goods Credit: ₦{limitUsage.maxLimit.toLocaleString('en-NG')} • Taken: ₦
                      {limitUsage.usedLimit.toLocaleString('en-NG')}
                      {limitUsage.usedBreakdownText ? ` ${limitUsage.usedBreakdownText}` : ''}
                    </span>
                    <span
                      className={
                        limitUsage.remainingLimit > 0
                          ? 'text-emerald-300 font-black shrink-0'
                          : 'text-rose-400 font-black shrink-0'
                      }
                    >
                      Avail: ₦{limitUsage.remainingLimit.toLocaleString('en-NG')}
                    </span>
                  </div>
                )
              )}

              {cartItems.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <ShoppingCart className="w-10 h-10 text-purple-500 mx-auto opacity-50" />
                  <p className="text-xs font-bold text-white">Your EasyBuy Cart is empty</p>
                  <p className="text-[11px] text-purple-300">
                    Tap <strong>Add Cart</strong> on goods to combine them into one weekly Sale Credit plan.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {cartItems.map((it) => (
                    <div
                      key={String(it.productId)}
                      className="p-2.5 rounded-2xl bg-[#251545] border border-purple-800/60 flex items-center gap-2.5"
                    >
                      <img
                        src={getThumbnailUrl(it.image)}
                        alt={it.name}
                        className="w-12 h-12 rounded-xl object-cover shrink-0 bg-purple-950"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold text-white truncate">{it.name}</p>
                        <p className="text-[10px] text-purple-300 font-mono">
                          ₦{it.price.toLocaleString()} each
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <div className="inline-flex items-center gap-1.5 bg-[#190c33] rounded-lg px-1.5 py-0.5 border border-purple-700/60">
                            <button
                              type="button"
                              onClick={() => handleCartQtyChange(it.productId, -1)}
                              className="p-0.5 text-purple-200 hover:text-white cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="text-[11px] font-black text-white min-w-[16px] text-center">
                              {it.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCartQtyChange(it.productId, 1)}
                              className="p-0.5 text-purple-200 hover:text-white cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="text-xs font-black text-amber-300 font-mono">
                            ₦{(it.price * it.qty).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveCartItem(it.productId)}
                        title="Remove item"
                        className="p-1.5 rounded-lg bg-rose-950/70 text-rose-300 hover:bg-rose-700 hover:text-white cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}

                  {/* Cart Summary */}
                  <div className="p-3 rounded-2xl bg-[#120822] border border-purple-700/60 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-purple-300">Subtotal ({cartItemCount} items):</span>
                      <span className="font-mono font-black text-white">
                        ₦{cartTotal.toLocaleString()}
                      </span>
                    </div>
                    {!isGuest && userLoanLimit && (
                      <>
                        <div className="flex justify-between">
                          <span className="text-purple-300">Your {userStars}-Star Goods Credit:</span>
                          <span className="font-mono font-bold text-purple-100">
                            ₦{limitUsage.maxLimit.toLocaleString('en-NG')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-purple-300">Goods Taken (Active/Pending):</span>
                          <span className="font-mono font-bold text-amber-300">
                            ₦{limitUsage.usedLimit.toLocaleString('en-NG')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-purple-300">You can still buy goods worth:</span>
                          <span
                            className={`font-mono font-black ${
                              cartTotal > limitUsage.remainingLimit
                                ? 'text-rose-400'
                                : 'text-emerald-400'
                            }`}
                          >
                            ₦{limitUsage.remainingLimit.toLocaleString('en-NG')}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between pt-1 border-t border-purple-900/60">
                      <span className="text-purple-300">
                        Pay {settings.downPercent}% Down Payment via Bank Transfer:
                      </span>
                      <span className="font-mono font-bold text-amber-300">
                        ₦{Math.round(cartTotal * (settings.downPercent / 100)).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Checkout Button */}
              {cartItems.length > 0 && (() => {
                const blockedByLimit =
                  !isGuest &&
                  (!limitUsage.eligible ||
                    userStars < 2 ||
                    cartTotal > limitUsage.remainingLimit ||
                    cartTotal < limitUsage.minAmount);
                return (
                  <button
                    type="button"
                    disabled={blockedByLimit}
                    onClick={handleCheckoutCartWithEasyBuy}
                    className={`w-full py-3 rounded-2xl text-xs font-black transition flex items-center justify-center gap-2 ${
                      blockedByLimit
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] hover:brightness-110 text-white shadow-lg cursor-pointer'
                    }`}
                  >
                    <span>
                      {blockedByLimit
                        ? limitUsage.remainingLimit <= 0
                          ? `Goods Credit Full — Pay Toward ₦${limitUsage.usedLimit.toLocaleString('en-NG')} Balance`
                          : `Can Still Buy Goods Worth ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}`
                        : `Apply for EasyBuy (₦${cartTotal.toLocaleString()})`}
                    </span>
                    {!blockedByLimit && <ArrowRight className="w-4 h-4" />}
                  </button>
                );
              })()}
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* ================= CUSTOM EASYBUY RECEIPT MODAL ================= */}
      {receiptModalData && (
        <EasyBuyReceiptModal
          receipt={receiptModalData}
          onClose={() => setReceiptModalData(null)}
          onViewMyOrders={() => setViewMode('my_loans')}
        />
      )}

      {/* Bottom Nav */}
      <BottomNav />
    </div>
  );
};
