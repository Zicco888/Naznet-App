import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ShopThemeToggle } from '../common/ShopThemeToggle';
import { useShopTheme } from '../../lib/shopTheme';
import {
  pbDb as supabase,
  pbFetchAllProductsWithVendors,
  pbFetchUserRecord,
  fetchUserCalculatedBalance,
} from '../../lib/pocketbaseClient';
import {
  ArrowLeft,
  ShoppingCart,
  Heart,
  Search,
  Star,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  Plus,
  Minus,
  Trash2,
  Package,
  Truck,
  Clock,
  Sparkles,
  X,
  Share2,
  Filter,
  Flame,
  ArrowRight,
  ShieldCheck,
  Check,
  MapPin,
  Wallet,
  CreditCard,
  Phone,
  User as UserIcon,
  Store,
  KeyRound,
  Copy,
  ShieldAlert,
  Info,
  Lock,
  ExternalLink,
  ChevronLeft,
  ZoomIn,
  ZoomOut,
  Calendar,
  Tag,
  FileText,
  Printer,
  MessageCircle,
  Download,
  Building2,
  Factory,
  Sprout,
  Globe,
  QrCode,
} from 'lucide-react';
import {
  MarketProduct,
  MarketCartItem,
  MarketOrder,
  MarketReview,
  Merchant,
  getMarketInventory,
  getMarketCart,
  saveMarketCart,
  addToMarketCart,
  updateMarketCartQty,
  removeFromMarketCart,
  clearMarketCart,
  getMarketWishlist,
  toggleMarketWishlist,
  isInMarketWishlist,
  getMarketOrders,
  saveMarketOrders,
  getMarketReviews,
  getMarketSettings,
  getMerchants,
  createEscrowOrder,
  disputeEscrowOrder,
  NIGERIAN_STATES,
  getMarketDeliveryFees,
  getStateDeliveryFee,
  canUserViewSecretKey,
  logSecretKeyView,
} from '../../utils/marketStorage';
import { updateUserBalance, getCurrentNaznetUser, NaznetUserV3 } from '../../utils/userStorage';
import {
  getDirectoryMarketShopTarget,
  setDirectoryMarketShopTarget,
  DirectoryMarketShopTarget,
  consumeMarketInitialView,
  mergeProductWithSupplement,
  setSingleShopTarget,
} from '../../lib/nigeriaDirectory';
import {
  fetchBuyerOrdersFromSupabase,
  fetchSellerSalesFromSupabase,
  migrateLocalStorageOrdersToSupabase,
  insertOrderSchemaAdaptive,
  safeQuantity,
  safeAmount,
  isOrderBuyer,
  isOrderSeller,
  isValidUuid,
  isSamePhone,
  isSelfPurchaseDbConstraintError,
  SELF_PURCHASE_TOAST_MESSAGE,
} from '../../lib/ordersEscrow';
import {
  holdEscrowFundsForNewOrder,
  refundEscrow,
  isCancelledOrderStatus,
} from '../../lib/shopWallet';
import {
  computeProductStockMetrics,
  buildOversellErrorMessage,
  reserveStockForPendingOrder,
} from '../../lib/shopInventory';
import {
  DeliveryChargeRates,
  DELIVERY_SETTINGS_UPDATED_EVENT,
  PICKUP_RECEIPT_NOTICE,
  calculateMultiVendorCartDelivery,
  fetchDeliveryChargeRatesFromPocketBase,
  getCachedDeliveryChargeRates,
  getDefaultProductTypeForCategory,
  normalizeDeliveryOption,
  recordNaznetDeliveryEarning,
  sanitizeProductTypeForCategory,
  setActiveShopRidersTarget,
} from '../../lib/deliverySettings';
import {
  TransactionChargeSettings,
  TRANSACTION_CHARGES_UPDATED_EVENT,
  fetchTransactionChargeSettings,
  getCachedTransactionChargeSettings,
  resolveRecordBuyerFee,
} from '../../lib/transactionCharges';
import {
  NIGERIA_ALL_STATES,
  NIGERIA_STATE_LGAS,
  extractOriginCityAndState,
  createInitialDeliveryTransport,
  confirmDeliveryAndSplitEscrowAtomic,
  disputeDeliveryOrderInSupabase,
  checkAndAutoConfirmExpiredDeliveries,
  DELIVERY_STAGE_FLOW,
  STAGE_INDEX_MAP,
  getDeliveryStageLabel,
  getDeliveryStageBadgeClass,
  formatAutoConfirmCountdown,
  formatTimelineTimestamp,
  DeliveryAddressDetails,
} from '../../lib/naznetTransport';
import {
  NAZNET_MARKET_CATEGORIES,
  getCategoryPlaceholderImage,
  isServiceCategory,
  normalizeMarketCategory,
} from '../../data/productCategories';
import {
  ShopInvoice,
  createInvoiceInSupabase,
  fetchInvoiceByIdOrNumberFromSupabase,
  fetchInvoicesForBuyerFromSupabase,
  buildInvoiceWhatsAppUrl,
  downloadInvoiceReceiptImage,
  resolveShopPhotoFields,
} from '../../lib/shopInvoices';
import { CreateInvoiceModal } from '../modals/CreateInvoiceModal';
import { ShopQrScannerModal } from '../modals/ShopQrScannerModal';
import {
  BusinessCategoryLabel,
  BUSINESS_CATEGORY_OPTIONS,
  normalizeBusinessCategory,
  getBusinessCategoryTheme,
  getProfileScreenForCategory,
  resolveShopBusinessCategory,
  resolveShopCacRcNumber,
  formatRcNumberDisplay,
} from '../../lib/businessCategories';
import {
  CACHE_TTL_5_MIN_MS,
  getThumbnailImageUrl,
  getDetailImageUrl,
  handleOptimizedImageError,
  getCachedValue,
  setCachedValue,
  invalidateCachePrefix,
} from '../../lib/imageOptimization';
import { MarketProductCard } from '../market/MarketProductCard';
import {
  BUYER_SELLING_LOCATION_FILTERS,
  QUICK_BUYER_LOCATION_CHIPS,
  formatSellingLocationBadge,
  isNationwideSellingLocation,
  matchesSellingLocationFilter,
  resolveNigeriaStateFromSellingLocation,
  resolveProductSellingLocation,
  resolveShopSellingLocation,
} from '../../lib/sellingLocation';
import { useDebounce } from '../../hooks/useDebounce';
import { isUserAuthenticated, savePostLoginRedirect } from '../../utils/platform';
import { isShopOpen } from '../../lib/shopStatus';
import confetti from 'canvas-confetti';

const MARKET_PRODUCTS_PER_PAGE = 20;

export const MarketScreen: React.FC = () => {
  const {
    user,
    navigateTo,
    fetchSupabaseUserData,
    fetchUserTransactionsFromSupabase,
  } = useApp();
  const [currentUserV3, setCurrentUserV3] = useState<NaznetUserV3>(() => getCurrentNaznetUser());
  const isGuestBuyer =
    !isUserAuthenticated(user) &&
    !(
      currentUserV3?.phone ||
      currentUserV3?.email ||
      (currentUserV3?.id && String(currentUserV3.id) !== 'guest')
    );

  const requireLoginForMarketAction = (message: string): boolean => {
    if (!isGuestBuyer) return false;
    savePostLoginRedirect('market', message);
    navigateTo('auth');
    return true;
  };

  const isMerchantUser =
    !isGuestBuyer &&
    (user?.isMerchant === true ||
      ['merchant', 'admin'].includes(String(user?.role || '').toLowerCase()));

  // Shared Dark Purple <-> Milk Color theme for EasyBuy & Naznet Market only
  const { theme: shopTheme, isMilk } = useShopTheme();

  // Consume initial view handoff (e.g. View Cart or Buy Now via Escrow from SingleShopScreen)
  const [initialMarketTarget] = useState(() => consumeMarketInitialView());

  // Navigation views within Market
  const [marketView, setMarketView] = useState<'shop' | 'cart' | 'orders' | 'wishlist'>(
    () => initialMarketTarget?.view || 'shop'
  );
  const [selectedProduct, setSelectedProduct] = useState<MarketProduct | null>(null);
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [selectedVariation, setSelectedVariation] = useState<string>('');
  const [zoomViewer, setZoomViewer] = useState<{
    urls: string[];
    idx: number;
    title: string;
  } | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [serviceBookingProduct, setServiceBookingProduct] = useState<MarketProduct | null>(null);
  const [serviceBookingNote, setServiceBookingNote] = useState('');
  const [serviceBookingSent, setServiceBookingSent] = useState(false);
  const touchStartXRef = React.useRef<number | null>(null);

  // Search & Filters (500ms debounced search)
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebounce(searchQuery, 500);
  const [selectedBusinessCategory, setSelectedBusinessCategory] = useState<'All' | BusinessCategoryLabel>('All');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedMarketLocation, setSelectedMarketLocation] = useState<string>('All Locations');
  const [activeDirectoryShop, setActiveDirectoryShop] = useState<DirectoryMarketShopTarget | null>(() =>
    getDirectoryMarketShopTarget()
  );

  // State data (5-min cached PocketBase products & vendors, 20 items/page pagination)
  const [inventory, setInventory] = useState<MarketProduct[]>([]);
  const [marketShops, setMarketShops] = useState<any[]>([]);
  const [productsPage, setProductsPage] = useState<number>(1);
  const [productsOffset, setProductsOffset] = useState<number>(0);
  const [hasMoreProducts, setHasMoreProducts] = useState<boolean>(false);
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState<boolean>(false);
  const shopMapRef = React.useRef<Map<string, any>>(new Map());
  const [cart, setCart] = useState<MarketCartItem[]>(() => {
    const u = getCurrentNaznetUser();
    return getMarketCart(u?.phone || u?.id || u?.accountNumber);
  });
  const [wishlist, setWishlist] = useState<(string | number)[]>(() => {
    const u = getCurrentNaznetUser();
    return getMarketWishlist(u?.phone || u?.id || u?.accountNumber);
  });
  const [buyerOrders, setBuyerOrders] = useState<MarketOrder[]>([]);
  const [sellerOrders, setSellerOrders] = useState<MarketOrder[]>([]);
  const [buyerInvoices, setBuyerInvoices] = useState<ShopInvoice[]>([]);
  const [selectedBuyerInvoice, setSelectedBuyerInvoice] = useState<ShopInvoice | null>(null);
  const [payUnpaidBuyerInvoice, setPayUnpaidBuyerInvoice] = useState<ShopInvoice | null>(null);
  const [ordersRoleTab, setOrdersRoleTab] = useState<'buyer' | 'seller' | 'invoices'>('buyer');
  const [isLoadingOrders, setIsLoadingOrders] = useState<boolean>(false);
  const [reviews, setReviews] = useState<MarketReview[]>(() => getMarketReviews());
  const [merchants, setMerchants] = useState<Merchant[]>(() => getMerchants());
  const [settings] = useState(() => getMarketSettings());

  // Delivery Fees & Delivery Option selection
  const [marketDeliveryFees, setMarketDeliveryFees] = useState<Record<string, number>>(() => getMarketDeliveryFees());
  const [selectedState, setSelectedState] = useState<string>('Plateau');
  const [stateSearchQuery, setStateSearchQuery] = useState('');
  const [isStateDropdownOpen, setIsStateDropdownOpen] = useState(false);
  const [deliveryOption, setDeliveryOption] = useState<'delivery' | 'pickup'>('delivery');
  // Naznet Market pays strictly from the unified Naznet Wallet balance ONLY
  const paymentMethod = 'escrow' as const;

  // Detail Modal state
  const [detailQuantity, setDetailQuantity] = useState(1);
  const [adminDeliveryRates, setAdminDeliveryRates] = useState<DeliveryChargeRates>(() =>
    getCachedDeliveryChargeRates()
  );
  const [chargeSettings, setChargeSettings] = useState<TransactionChargeSettings>(() =>
    getCachedTransactionChargeSettings()
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Cart & Checkout state
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'cart' | 'address' | 'confirmation'>(
    () => initialMarketTarget?.checkoutStep || 'cart'
  );
  const [confirmedOrder, setConfirmedOrder] = useState<MarketOrder | null>(null);
  const [confirmedOrders, setConfirmedOrders] = useState<MarketOrder[]>([]);
  const [confirmedSecretKey, setConfirmedSecretKey] = useState<string | null>(null);
  const [copiedKeysMap, setCopiedKeysMap] = useState<Record<string, boolean>>({});

  // Checkout address form (All 6 fields required when Delivery to my location is selected)
  const [recipientName, setRecipientName] = useState(currentUserV3.name || user?.fullName || '');
  const [recipientPhone, setRecipientPhone] = useState(currentUserV3.phone || user?.phoneNumber || '');
  const [lgaName, setLgaName] = useState('Jos North');
  const [areaStreet, setAreaStreet] = useState('');
  const [houseNumber, setHouseNumber] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [confirmingDeliveryOrderId, setConfirmingDeliveryOrderId] = useState<string | null>(null);

  // Secret Key Security & PIN Modal state
  const [secretKeyPinOrder, setSecretKeyPinOrder] = useState<MarketOrder | null>(null);
  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [revealedKeyOrder, setRevealedKeyOrder] = useState<MarketOrder | null>(null);
  const [revealCountdown, setRevealCountdown] = useState(10);
  const [copiedKey, setCopiedKey] = useState(false);

  // Dispute Modal & Cancel Order Modal in Orders tab
  const [disputeOrder, setDisputeOrder] = useState<MarketOrder | null>(null);
  const [disputeReasonText, setDisputeReasonText] = useState('');
  const [cancelOrderTarget, setCancelOrderTarget] = useState<MarketOrder | null>(null);
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);

  // Order tracking modal
  const [trackingOrder, setTrackingOrder] = useState<MarketOrder | null>(null);
  const [orderFilterTab, setOrderFilterTab] = useState<'All' | 'Pending' | 'Shipped' | 'Delivered' | 'Cancelled'>('All');

  // Self-Purchase Protection: Track ALL shops owned by current user (supports 1 or 2+ shops)
  const [ownedShopIds, setOwnedShopIds] = useState<Set<string>>(() => new Set());
  const [ownedShopPhones, setOwnedShopPhones] = useState<Set<string>>(() => new Set());
  const [selfPurchaseModalItems, setSelfPurchaseModalItems] = useState<MarketCartItem[] | null>(null);

  const activeAuthUserId = useMemo(() => {
    if (!user?.id) return null;
    if (isValidUuid(String(user.id))) return String(user.id);
    if (currentUserV3?.id && isValidUuid(String(currentUserV3.id))) return String(currentUserV3.id);
    return null;
  }, [user?.id, currentUserV3?.id]);

  const isLoggedInUser = Boolean(
    user?.id && activeAuthUserId && (user?.phoneNumber || currentUserV3?.phone || user?.email)
  );

  // Load Admin Delivery Charges Settings & Transaction Charges Settings and keep synced live
  useEffect(() => {
    let active = true;
    fetchDeliveryChargeRatesFromPocketBase().then((res) => {
      if (active) setAdminDeliveryRates(res.rates);
    });
    fetchTransactionChargeSettings().then((settingsRes) => {
      if (active) setChargeSettings(settingsRes.settings);
    });
    const onRatesUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<DeliveryChargeRates>).detail;
      setAdminDeliveryRates(detail || getCachedDeliveryChargeRates());
    };
    const onChargesUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<TransactionChargeSettings>).detail;
      setChargeSettings(detail || getCachedTransactionChargeSettings());
    };
    window.addEventListener(DELIVERY_SETTINGS_UPDATED_EVENT, onRatesUpdated);
    window.addEventListener(TRANSACTION_CHARGES_UPDATED_EVENT, onChargesUpdated);
    return () => {
      active = false;
      window.removeEventListener(DELIVERY_SETTINGS_UPDATED_EVENT, onRatesUpdated);
      window.removeEventListener(TRANSACTION_CHARGES_UPDATED_EVENT, onChargesUpdated);
    };
  }, []);

  // Load all shops owned by the current user so self-purchase is blocked across ALL of their shops
  useEffect(() => {
    let cancelled = false;
    const loadOwnedShops = async () => {
      if (!activeAuthUserId) {
        if (!cancelled) {
          setOwnedShopIds(new Set());
          setOwnedShopPhones(new Set());
        }
        return;
      }
      try {
        const { data: myShops } = await supabase
          .from('shops')
          .select('id, phone')
          .eq('owner_id', activeAuthUserId);
        if (cancelled) return;
        const ids = new Set<string>();
        const phones = new Set<string>();
        for (const s of myShops || []) {
          if (s?.id) ids.add(String(s.id));
          if (s?.phone) phones.add(String(s.phone));
        }
        setOwnedShopIds(ids);
        setOwnedShopPhones(phones);
      } catch (err) {
        console.warn('Could not load owned shops for self-purchase guard:', err);
      }
    };
    loadOwnedShops();
    return () => {
      cancelled = true;
    };
  }, [activeAuthUserId]);

  const NEW_PRODUCT_WINDOW_MS = 48 * 60 * 60 * 1000;

  const parseProductTimestampMs = (val: unknown): number => {
    if (!val) return 0;
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const str = String(val).trim();
    if (!str) return 0;
    const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str) ? str.replace(' ', 'T') : str;
    const ms = Date.parse(iso);
    return Number.isNaN(ms) ? 0 : ms;
  };

  const isProductCreatedWithin48Hours = (createdAt: unknown): boolean => {
    const ms = parseProductTimestampMs(createdAt);
    if (ms <= 0) return false;
    const ageMs = Date.now() - ms;
    return ageMs <= NEW_PRODUCT_WINDOW_MS && ageMs >= -5 * 60 * 1000;
  };

  const compareProductsNewestFirst = (a: MarketProduct, b: MarketProduct): number => {
    const aMs = parseProductTimestampMs(a.createdAt);
    const bMs = parseProductTimestampMs(b.createdAt);
    if (bMs !== aMs) return bMs - aMs;
    return 0;
  };

  const mapRawProductToMarketProduct = (
    rawProd: any,
    activeShopMap: Map<string, any>
  ): MarketProduct => {
    const prod = mergeProductWithSupplement(rawProd);
    const resolvedName = String(
      rawProd?.name || rawProd?.title || prod.name || prod.title || 'Unnamed Product'
    ).trim();

    const rawVendorField =
      typeof rawProd?.vendor === 'string'
        ? rawProd.vendor.trim()
        : typeof prod?.vendor === 'string'
        ? prod.vendor.trim()
        : '';

    const vendorRefStr = String(
      rawVendorField ||
        rawProd?.shop_id ||
        rawProd?.vendor_id ||
        prod.shop_id ||
        prod.vendor_id ||
        ''
    ).trim();

    const expandedShop =
      rawProd?.expand?.vendor ||
      prod?.expand?.vendor ||
      rawProd?.expand?.vendor_id ||
      rawProd?.expand?.shop_id ||
      prod?.expand?.vendor_id ||
      prod?.expand?.shop_id ||
      prod?.shops ||
      null;

    const joinedShop =
      expandedShop ||
      (vendorRefStr && activeShopMap.get(vendorRefStr)) ||
      (vendorRefStr && activeShopMap.get(`name:${vendorRefStr.toLowerCase()}`)) ||
      {};

    const hasVendorRecord = Boolean(
      joinedShop && (joinedShop.id || joinedShop.shop_name || joinedShop.name)
    );
    const isVendorVerified = hasVendorRecord
      ? joinedShop.is_verified === false
        ? false
        : Boolean(
            joinedShop.is_verified === true ||
              joinedShop.is_approved === true ||
              joinedShop.cac_verified === true ||
              String(joinedShop.status || '').trim().toLowerCase() === 'approved' ||
              String(joinedShop.status || '').trim().toLowerCase() === 'verified' ||
              String(joinedShop.status || '').trim().toLowerCase() === 'active'
          )
      : false;

    const resolvedVendorName = String(
      expandedShop?.shop_name ||
        expandedShop?.name ||
        joinedShop?.shop_name ||
        joinedShop?.name ||
        rawProd?.shop_name ||
        rawProd?.vendor_name ||
        prod.shop_name ||
        prod.vendor_name ||
        rawVendorField ||
        'Naznet Store'
    ).trim();

    const shopPhotos = resolveShopPhotoFields(joinedShop);
    const resolvedBizCat = resolveShopBusinessCategory(joinedShop);
    const resolvedRcNo = resolveShopCacRcNumber(joinedShop);
    const price = Number(rawProd?.price ?? prod.price ?? 0) || 0;
    const oldPriceVal = Number(prod.old_price || prod.original_price || 0);
    const hasDiscount = oldPriceVal > price && price > 0;
    const discountPct =
      Number(prod.discount_percent || 0) > 0
        ? Number(prod.discount_percent)
        : hasDiscount
        ? Math.round(((oldPriceVal - price) / oldPriceVal) * 100)
        : 0;
    const cat = normalizeMarketCategory(
      rawProd?.category || prod.category,
      resolvedName,
      joinedShop?.business_type || joinedShop?.category || joinedShop?.description
    );
    const serviceFlag = isServiceCategory(cat);
    const unlimitedFlag = Boolean(prod.unlimited_stock) || serviceFlag;
    const rawImages = Array.isArray(prod.images)
      ? prod.images.filter((u: unknown) => typeof u === 'string' && u.trim().length > 0)
      : [];
    const imageUrlStr =
      typeof rawProd?.image_url === 'string' && rawProd.image_url.trim()
        ? rawProd.image_url.trim()
        : typeof rawProd?.image === 'string' && rawProd.image.trim()
        ? rawProd.image.trim()
        : typeof prod.image_url === 'string' && prod.image_url.trim()
        ? prod.image_url.trim()
        : typeof prod.image === 'string'
        ? prod.image.trim()
        : '';
    const resolvedImages =
      rawImages.length > 0
        ? rawImages
        : imageUrlStr
        ? [imageUrlStr]
        : [getCategoryPlaceholderImage(cat)];
    const locText =
      [
        prod.location_market || joinedShop?.market_name || joinedShop?.market,
        prod.location_state || joinedShop?.state,
      ]
        .filter(Boolean)
        .join(', ') ||
      joinedShop?.address ||
      joinedShop?.location ||
      'Nigeria';

    const stockMetrics = computeProductStockMetrics({
      ...prod,
      stock: rawProd?.stock !== undefined ? rawProd.stock : prod.stock,
    });

    return {
      id: rawProd?.id ?? prod.id,
      name: resolvedName,
      category: cat,
      subCategory: prod.sub_category || undefined,
      brand: prod.brand || undefined,
      condition: prod.condition || 'New',
      size: prod.size || undefined,
      color: prod.color || undefined,
      cost: price ? Math.round(price * 0.8) : 0,
      price: hasDiscount ? oldPriceVal : price,
      oldPrice: hasDiscount ? oldPriceVal : undefined,
      discount: discountPct,
      finalPrice: price,
      stock: unlimitedFlag ? 999 : stockMetrics.availableStock,
      physicalStock: unlimitedFlag ? 999 : stockMetrics.stock,
      reservedStock: unlimitedFlag ? 0 : stockMetrics.reservedStock,
      outOfStock: Boolean(
        rawProd?.is_out_of_stock ||
          rawProd?.out_of_stock ||
          prod?.is_out_of_stock ||
          prod?.out_of_stock
      ),
      unlimitedStock: unlimitedFlag,
      isService: serviceFlag,
      sold: 0,
      rating: 5.0,
      images: resolvedImages,
      description:
        prod.description || `${resolvedName} available at ${resolvedVendorName}.`,
      deliveryFee:
        prod.delivery_fee !== undefined && prod.delivery_fee !== null
          ? Number(prod.delivery_fee)
          : undefined,
      deliveryType: prod.delivery_type || undefined,
      negotiable: Boolean(prod.negotiable),
      warranty: prod.warranty || undefined,
      returnPolicy: prod.return_policy || '7 Days Return if not as described',
      tags:
        typeof prod.tags === 'string'
          ? prod.tags
          : Array.isArray(prod.tags)
          ? prod.tags.join(', ')
          : undefined,
      locationState: prod.location_state || joinedShop?.state || undefined,
      locationMarket: prod.location_market || joinedShop?.market_name || joinedShop?.market || undefined,
      sellingLocation:
        resolveProductSellingLocation(
          prod,
          joinedShop,
          prod.location_state || joinedShop?.state || undefined
        ) || undefined,
      productType: prod.productType || prod.product_type || undefined,
      bagWeight: prod.bagWeight || prod.bag_weight || undefined,
      jerrycanSize: prod.jerrycanSize || prod.jerrycan_size || undefined,
      status: 'active',
      createdAt: String(rawProd?.created || rawProd?.created_at || prod.created || prod.created_at || ''),
      merchantId: joinedShop?.id || vendorRefStr || 'merchant',
      sellerOwnerId: joinedShop?.owner_id || prod.owner_id || undefined,
      merchantShopName: resolvedVendorName,
      merchantLocation: locText,
      merchantPhone: joinedShop?.phone || '',
      pickupAddress: joinedShop?.market || joinedShop?.address || joinedShop?.location || 'Shop Pickup',
      businessCategory: resolvedBizCat,
      cacRcNumber: resolvedRcNo || undefined,
      shopLogoUrl: shopPhotos.logoUrl || undefined,
      shopOwnerName: joinedShop?.owner_name || undefined,
      shopCacVerified: Boolean(joinedShop?.cac_verified),
      vendorVerified: isVendorVerified,
      shopStallNumber: joinedShop?.stall_number || undefined,
      shopState: joinedShop?.state || undefined,
      shopCreatedAt: joinedShop?.created_at || joinedShop?.created || undefined,
      shopIsOpen: isShopOpen(joinedShop),
      isFeatured: true,
      isNewArrival: isProductCreatedWithin48Hours(
        rawProd?.created || rawProd?.created_at || prod.created || prod.created_at
      ),
      isTopSelling: false,
    };
  };

  const buildVendorLookupMap = (shopsList: any[]): Map<string, any> => {
    const map = new Map<string, any>();
    shopsList.forEach((s: any) => {
      if (s?.id) map.set(String(s.id), s);
      if (s?.name) map.set(`name:${String(s.name).trim().toLowerCase()}`, s);
      if (s?.shop_name) map.set(`name:${String(s.shop_name).trim().toLowerCase()}`, s);
    });
    return map;
  };

  const fetchMarketCatalogPage = async (_offset: number, append: boolean, forceRefresh = false) => {
    if (!append && !forceRefresh) {
      const cached = getCachedValue<{
        shops: any[];
        products: MarketProduct[];
        hasMore: boolean;
        offset: number;
      }>('market_catalog_v1');
      if (cached && cached.products.length > 0) {
        const sortedCached = [...cached.products].sort(compareProductsNewestFirst);
        setMarketShops(cached.shops);
        shopMapRef.current = buildVendorLookupMap(cached.shops);
        setInventory(sortedCached);
        setHasMoreProducts(false);
        setProductsOffset(sortedCached.length);
        return;
      }
    }

    if (append) {
      setIsLoadingMoreProducts(true);
    }

    try {
      // Fetch products (sorted newest-first with sort="-created" & expand=vendor) & vendors from PocketBase
      const { products: rawProducts, vendors: rawVendors } =
        await pbFetchAllProductsWithVendors({ forceRefresh });

      const enrichedShops = (rawVendors || []).map((s: any) => {
        const photos = resolveShopPhotoFields(s);
        const businessCategory = resolveShopBusinessCategory(s);
        const cacRcNumber = resolveShopCacRcNumber(s);
        const resolvedSellingLoc = resolveShopSellingLocation(s, s.state || undefined);
        return {
          ...s,
          name: s.name || s.shop_name || 'Naznet Store',
          business_category: businessCategory,
          cac_rc_number: cacRcNumber || undefined,
          sellingLocation: resolvedSellingLoc || undefined,
          selling_location: resolvedSellingLoc || undefined,
          logo_url: photos.logoUrl || s.logo_url || null,
        };
      });

      setMarketShops(enrichedShops);
      const activeShopMap = buildVendorLookupMap(enrichedShops);
      shopMapRef.current = activeShopMap;

      // Map EVERY product record returned by PocketBase and enforce Newest First order
      const mappedProducts = rawProducts.map((rawProd) =>
        mapRawProductToMarketProduct(rawProd, activeShopMap)
      );

      const uniqueProducts = Array.from(
        new Map(mappedProducts.map((p) => [String(p.id), p])).values()
      ).sort(compareProductsNewestFirst);

      console.log('[Naznet Market] Mapped products ready for UI (newest first):', {
        count: uniqueProducts.length,
        items: uniqueProducts.map((p) => ({
          id: p.id,
          name: p.name,
          createdAt: p.createdAt,
          price: p.finalPrice,
          stock: p.stock,
          vendor: p.merchantShopName,
          vendorVerified: p.vendorVerified,
          category: p.category,
        })),
      });

      setHasMoreProducts(false);
      setProductsOffset(uniqueProducts.length);
      setInventory(uniqueProducts);

      if (uniqueProducts.length > 0) {
        setCachedValue(
          'market_catalog_v1',
          {
            shops: enrichedShops,
            products: uniqueProducts,
            hasMore: false,
            offset: uniqueProducts.length,
          },
          CACHE_TTL_5_MIN_MS
        );
      }
    } catch (err) {
      console.log('[Naznet Market] Error fetching PocketBase products:', err);
      if (!append) setInventory([]);
    } finally {
      setIsLoadingMoreProducts(false);
    }
  };

  // Sync only local cart/wishlist/reviews state (ZERO Supabase egress!)
  const reloadLocalMarketState = () => {
    const freshUser = getCurrentNaznetUser();
    setCurrentUserV3(freshUser);
    const userId = freshUser?.phone || freshUser?.id || freshUser?.accountNumber;
    setCart(getMarketCart(userId));
    setWishlist(getMarketWishlist(userId));
    setReviews(getMarketReviews());
    setMerchants(getMerchants());
    setMarketDeliveryFees(getMarketDeliveryFees());
  };

  // Reload data from Supabase (uses cache on tab switches, forceRefresh only on actual updates)
  const reloadData = (options?: { forceCatalog?: boolean; skipCatalog?: boolean }) => {
    reloadLocalMarketState();
    const freshUser = getCurrentNaznetUser();

    if (!options?.skipCatalog) {
      void fetchMarketCatalogPage(0, false, Boolean(options?.forceCatalog));
    }

    // Live query Supabase wishlist & STRICTLY isolated buyer/seller orders for logged-in user
    const resolvedUuid =
      user?.id && isValidUuid(String(user.id))
        ? String(user.id)
        : user?.id && freshUser?.id && isValidUuid(String(freshUser.id))
        ? String(freshUser.id)
        : null;

    if (!resolvedUuid) {
      setBuyerOrders([]);
      setSellerOrders([]);
      setBuyerInvoices([]);
      setRevealedKeyOrder(null);
      setSecretKeyPinOrder(null);
      return;
    }

    supabase
      .from('wishlist')
      .select('product_id')
      .eq('user_id', resolvedUuid)
      .then(({ data: wData }) => {
        if (wData && wData.length > 0) {
          const pIds = wData.map((row: any) => row.product_id);
          setWishlist((prev) => Array.from(new Set([...prev, ...pIds])));
        }
      });

    (async () => {
      setIsLoadingOrders(true);
      try {
        await migrateLocalStorageOrdersToSupabase({
          id: resolvedUuid,
          phone: freshUser?.phone || user?.phoneNumber,
        });

        const [bOrders, sOrders, bInvoicesRes] = await Promise.all([
          fetchBuyerOrdersFromSupabase(resolvedUuid),
          fetchSellerSalesFromSupabase(resolvedUuid, user?.merchantId || null),
          fetchInvoicesForBuyerFromSupabase(resolvedUuid, freshUser?.phone || user?.phoneNumber),
        ]);
        setBuyerOrders(bOrders);
        setSellerOrders(sOrders);
        setBuyerInvoices(bInvoicesRes.invoices || []);

        // Keep open tracking modal in sync with latest DB order status
        setTrackingOrder((prev) => {
          if (!prev) return null;
          const allUpdated = [...bOrders, ...sOrders];
          return allUpdated.find((o) => (o.dbOrderId || o.id) === (prev.dbOrderId || prev.id)) || prev;
        });

        // 24-Hour Auto-Confirm Check for Delivered Orders (if Buyer hasn't confirmed or disputed within 24h)
        const deliveredUnconfirmed = bOrders.filter(
          (o) =>
            o.deliveryOption === 'delivery' &&
            o.transport?.delivery_status === 'delivered' &&
            o.transport?.delivered_at &&
            !o.fundsReleased
        );
        if (deliveredUnconfirmed.length > 0) {
          const autoRes = await checkAndAutoConfirmExpiredDeliveries(
            deliveredUnconfirmed.map((o) => ({
              id: o.dbOrderId || o.id,
              status: 'pending',
              items: [{ transport: o.transport }],
            }))
          );
          if (autoRes.autoConfirmedCount > 0) {
            const refreshedBuyer = await fetchBuyerOrdersFromSupabase(resolvedUuid);
            setBuyerOrders(refreshedBuyer);
          }
        }
      } catch (err) {
        console.warn('Error fetching user escrow orders:', err);
        setBuyerOrders([]);
        setSellerOrders([]);
        setBuyerInvoices([]);
      } finally {
        setIsLoadingOrders(false);
      }
    })();
  };

  // Event-driven sync + gentle 30-second polling ONLY while Orders tab is active (zero products polling/realtime)
  useEffect(() => {
    if (!activeAuthUserId) return;
    const refreshBuyerInvoices = async () => {
      const bRes = await fetchInvoicesForBuyerFromSupabase(activeAuthUserId, user?.phoneNumber);
      setBuyerInvoices(bRes.invoices || []);
    };
    const onInvEvent = () => {
      refreshBuyerInvoices();
    };
    window.addEventListener('naznet_invoice_updated', onInvEvent);
    window.addEventListener('naznet_market_orders_updated', onInvEvent);

    return () => {
      window.removeEventListener('naznet_invoice_updated', onInvEvent);
      window.removeEventListener('naznet_market_orders_updated', onInvEvent);
    };
  }, [activeAuthUserId, user?.phoneNumber]);

  // 30-second Orders polling ONLY when buyer/seller is viewing Orders tab (never polls products)
  useEffect(() => {
    if (marketView !== 'orders' || !activeAuthUserId) return;
    const pollTimer = setInterval(() => {
      reloadData({ skipCatalog: true });
    }, 30_000);
    return () => clearInterval(pollTimer);
  }, [marketView, activeAuthUserId]);

  // 10-Second Auto-Hide Countdown Timer for Revealed Escrow Secret Key
  useEffect(() => {
    if (!revealedKeyOrder) return;
    if (revealCountdown <= 0) {
      setRevealedKeyOrder(null);
      return;
    }
    const timer = setInterval(() => {
      setRevealCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setRevealedKeyOrder(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [revealedKeyOrder, revealCountdown]);

  // Filter orders strictly for active tab (Buyer vs Seller) - NEVER merge Buyer & Seller lists
  const myOrders = useMemo(() => {
    if (!activeAuthUserId) return [];
    return buyerOrders.filter((o) => isOrderBuyer(o, activeAuthUserId));
  }, [buyerOrders, activeAuthUserId]);

  const mySales = useMemo(() => {
    if (!activeAuthUserId) return [];
    return sellerOrders.filter((o) => isOrderSeller(o, activeAuthUserId, user?.merchantId));
  }, [sellerOrders, activeAuthUserId, user?.merchantId]);

  const activeRoleOrders = ordersRoleTab === 'buyer' ? myOrders : mySales;

  const displayedMyOrders = useMemo(() => {
    return activeRoleOrders.filter((o) =>
      orderFilterTab === 'All' ? true : o.status === orderFilterTab
    );
  }, [activeRoleOrders, orderFilterTab]);

  useEffect(() => {
    // Cache-first on mount (5-minute TTL for vendors & products — do NOT refetch on every page open)
    reloadData({ forceCatalog: false });
    const handleCatalogRefresh = () => {
      invalidateCachePrefix('market_');
      setProductsPage(1);
      reloadData({ forceCatalog: true });
    };
    const handleOrdersOnlyRefresh = () => {
      reloadData({ skipCatalog: true });
    };
    const handleLocalOnlyRefresh = () => {
      reloadLocalMarketState();
    };

    window.addEventListener('naznet_market_updated', handleCatalogRefresh);
    window.addEventListener('naznet_merchants_updated', handleCatalogRefresh);
    window.addEventListener('naznet_shop_status_updated', handleCatalogRefresh);
    window.addEventListener('naznet_market_orders_updated', handleOrdersOnlyRefresh);
    window.addEventListener('naznet_invoice_updated', handleOrdersOnlyRefresh);
    window.addEventListener('naznet_market_cart_updated', handleLocalOnlyRefresh);
    window.addEventListener('naznet_market_wishlist_updated', handleLocalOnlyRefresh);
    window.addEventListener('naznet_users_updated', handleLocalOnlyRefresh);

    return () => {
      window.removeEventListener('naznet_invoice_updated', handleOrdersOnlyRefresh);
      window.removeEventListener('naznet_market_updated', handleCatalogRefresh);
      window.removeEventListener('naznet_market_cart_updated', handleLocalOnlyRefresh);
      window.removeEventListener('naznet_market_wishlist_updated', handleLocalOnlyRefresh);
      window.removeEventListener('naznet_market_orders_updated', handleOrdersOnlyRefresh);
      window.removeEventListener('naznet_merchants_updated', handleCatalogRefresh);
      window.removeEventListener('naznet_shop_status_updated', handleCatalogRefresh);
      window.removeEventListener('naznet_users_updated', handleLocalOnlyRefresh);
    };
  }, [user?.id]);

  // Reset product page when 500ms-debounced search or filters change
  useEffect(() => {
    setProductsPage(1);
  }, [debouncedSearchQuery, selectedBusinessCategory, selectedCategory, selectedMarketLocation, activeDirectoryShop]);

  // Use cached Market products when returning to the main Shop view (no redundant API refetch within 5 min)
  useEffect(() => {
    if (marketView === 'shop') {
      void fetchMarketCatalogPage(0, false, false);
    }
  }, [marketView]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  // Categories list (All + EXACT 8 Naznet Market Categories)
  const categories = useMemo(() => {
    return ['All', ...NAZNET_MARKET_CATEGORIES];
  }, []);

  // Selling Location quick chips (Kano, Lagos, Abuja FCT, etc.)
  const marketLocations = QUICK_BUYER_LOCATION_CHIPS;

  const userBusinessTheme = getBusinessCategoryTheme(user?.businessCategory);
  const UserBusinessIcon =
    userBusinessTheme.category === 'Company'
      ? Building2
      : userBusinessTheme.category === 'Factory'
      ? Factory
      : userBusinessTheme.category === 'Farm'
      ? Sprout
      : Store;

  const openBusinessProfileFromShop = (shopRow: any) => {
    const resolvedCategory = resolveShopBusinessCategory(shopRow);
    const resolvedRc = resolveShopCacRcNumber(shopRow);
    setSingleShopTarget({
      shopId: shopRow.id,
      shopName: shopRow.name,
      ownerId: shopRow.owner_id,
      ownerName: shopRow.owner_name || null,
      ownerPhotoUrl: shopRow.owner_photo_url || null,
      logoUrl: shopRow.logo_url || null,
      cacCertificateUrl: shopRow.cac_certificate_url || null,
      cacVerified: Boolean(shopRow.cac_verified),
      cacRcNumber: resolvedRc || null,
      businessCategory: resolvedCategory,
      stallNumber: shopRow.stall_number || null,
      marketName: shopRow.market_name || shopRow.market || null,
      state: shopRow.state || null,
      sellingLocation: resolveShopSellingLocation(shopRow, shopRow.state || null) || null,
      phone: shopRow.phone || null,
      description: shopRow.description || null,
      isVerified:
        shopRow.is_verified === false
          ? false
          : shopRow.is_verified === true ||
            shopRow.status === 'active' ||
            shopRow.is_approved === true,
      createdAt: shopRow.created_at,
      returnTo: 'market',
    });
    navigateTo(getProfileScreenForCategory(resolvedCategory));
  };

  const openBusinessProfileFromProduct = (prod: MarketProduct) => {
    const matchedShop = marketShops.find(
      (s) =>
        (prod.merchantId && String(s.id) === String(prod.merchantId)) ||
        (prod.merchantShopName &&
          String(s.name || '').trim().toLowerCase() === prod.merchantShopName.trim().toLowerCase())
    );
    if (matchedShop) {
      openBusinessProfileFromShop(matchedShop);
      return;
    }
    const resolvedCategory = normalizeBusinessCategory(prod.businessCategory);
    setSingleShopTarget({
      shopId: prod.merchantId ? String(prod.merchantId) : undefined,
      shopName: prod.merchantShopName || 'Naznet Store',
      ownerId: prod.sellerOwnerId ? String(prod.sellerOwnerId) : undefined,
      ownerName: prod.shopOwnerName || null,
      ownerPhotoUrl: prod.shopOwnerPhotoUrl || null,
      logoUrl: prod.shopLogoUrl || null,
      cacCertificateUrl: prod.shopCacCertificateUrl || null,
      cacVerified: Boolean(prod.shopCacVerified),
      cacRcNumber: prod.cacRcNumber || null,
      businessCategory: resolvedCategory,
      stallNumber: prod.shopStallNumber || null,
      marketName: prod.locationMarket || prod.merchantLocation || null,
      state: prod.shopState || prod.locationState || null,
      sellingLocation: prod.sellingLocation || prod.shopState || prod.locationState || null,
      phone: prod.merchantPhone || null,
      isVerified: prod.vendorVerified !== false,
      createdAt: prod.shopCreatedAt || prod.createdAt,
      returnTo: 'market',
    });
    navigateTo(getProfileScreenForCategory(resolvedCategory));
  };

  const filteredMarketShops = useMemo(() => {
    const qLower = debouncedSearchQuery.trim().toLowerCase();
    return marketShops.filter((s) => {
      // Closed / locked shops MUST NOT appear in Market shop list
      if (!isShopOpen(s)) return false;

      const cat = resolveShopBusinessCategory(s);
      if (selectedBusinessCategory !== 'All' && cat !== selectedBusinessCategory) {
        return false;
      }
      if (selectedMarketLocation !== 'All Locations' && selectedMarketLocation !== 'All Markets') {
        const shopSellLoc = resolveShopSellingLocation(s, s.state || undefined);
        if (!matchesSellingLocationFilter(shopSellLoc, selectedMarketLocation, s.state)) {
          return false;
        }
      }
      if (qLower) {
        const hay = [
          s.name,
          s.owner_name,
          s.market_name,
          s.market,
          s.state,
          s.sellingLocation,
          s.selling_location,
          s.address,
          s.cac_rc_number,
          cat,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(qLower)) return false;
      }
      return true;
    });
  }, [marketShops, selectedBusinessCategory, selectedMarketLocation, debouncedSearchQuery]);

  // Filtered inventory (500ms debounced search)
  const filteredProducts = useMemo(() => {
    const qLower = debouncedSearchQuery.trim().toLowerCase();
    return inventory.filter((prod) => {
      if (prod.status === 'inactive') return false;

      // Closed / locked shop products MUST NOT appear in Market, Home, Categories, or Search
      if (prod.shopIsOpen === false) return false;
      const prodShopRecord =
        (prod.merchantId ? shopMapRef.current.get(String(prod.merchantId)) : null) ||
        (prod.merchantShopName
          ? shopMapRef.current.get(`name:${String(prod.merchantShopName).trim().toLowerCase()}`)
          : null);
      if (prodShopRecord && !isShopOpen(prodShopRecord)) return false;

      // Hide out-of-stock products completely from Naznet Market (All, Markets, Categories, Search)
      const isUnlim =
        Boolean(prod.unlimitedStock) ||
        Boolean(prod.isService) ||
        isServiceCategory(prod.category);
      if (!isUnlim) {
        const availStock = Number(prod.stock ?? 0);
        const physStock =
          prod.physicalStock !== undefined ? Number(prod.physicalStock) : availStock;
        if (availStock <= 0 || physStock <= 0 || Boolean(prod.outOfStock)) {
          return false;
        }
      }

      // Business Category filter (All | Market Shop | Company | Factory | Farm)
      let matchBusinessCategory = true;
      if (selectedBusinessCategory !== 'All') {
        matchBusinessCategory = normalizeBusinessCategory(prod.businessCategory) === selectedBusinessCategory;
      }

      // Category filter
      let matchCategory = true;
      if (selectedCategory === 'All') {
        matchCategory = true;
      } else {
        const pCat = normalizeMarketCategory(prod.category, prod.name).toLowerCase();
        const sCat = selectedCategory.toLowerCase();
        matchCategory = pCat === sCat;
      }

      // Selling Location filter: when buyer filters by a location (e.g. Kano),
      // ONLY show products with sellingLocation = Kano OR Nationwide
      let matchMarket = true;
      if (selectedMarketLocation !== 'All Locations' && selectedMarketLocation !== 'All Markets') {
        matchMarket = matchesSellingLocationFilter(
          prod.sellingLocation,
          selectedMarketLocation,
          prod.locationState || prod.shopState
        );
      }

      // Shop target from Explore Nigeria directory
      let matchDirectoryShop = true;
      if (activeDirectoryShop) {
        const targetId = String(activeDirectoryShop.shopId || '').trim();
        const targetName = String(activeDirectoryShop.shopName || activeDirectoryShop.businessName || '').trim().toLowerCase();
        matchDirectoryShop =
          (Boolean(targetId) && String(prod.merchantId) === targetId) ||
          (Boolean(targetName) && (prod.merchantShopName || '').toLowerCase().includes(targetName));
      }

      // Search filter (debounced 500ms)
      const matchSearch =
        !qLower ||
        prod.name.toLowerCase().includes(qLower) ||
        (prod.merchantShopName || '').toLowerCase().includes(qLower) ||
        (prod.merchantLocation || '').toLowerCase().includes(qLower) ||
        (prod.sellingLocation || '').toLowerCase().includes(qLower) ||
        (prod.businessCategory || '').toLowerCase().includes(qLower) ||
        (prod.cacRcNumber || '').toLowerCase().includes(qLower) ||
        (prod.category || '').toLowerCase().includes(qLower) ||
        (prod.subCategory || '').toLowerCase().includes(qLower) ||
        (prod.brand || '').toLowerCase().includes(qLower) ||
        (prod.tags || '').toLowerCase().includes(qLower) ||
        prod.description.toLowerCase().includes(qLower);

      return matchBusinessCategory && matchCategory && matchMarket && matchDirectoryShop && matchSearch;
    }).sort(compareProductsNewestFirst);
  }, [
    inventory,
    selectedBusinessCategory,
    selectedCategory,
    selectedMarketLocation,
    activeDirectoryShop,
    debouncedSearchQuery,
  ]);

  const totalProductPages = Math.max(1, Math.ceil(filteredProducts.length / MARKET_PRODUCTS_PER_PAGE));
  const safeProductsPage = Math.min(productsPage, totalProductPages);
  const paginatedProducts = useMemo(() => {
    const start = (safeProductsPage - 1) * MARKET_PRODUCTS_PER_PAGE;
    return filteredProducts.slice(start, start + MARKET_PRODUCTS_PER_PAGE);
  }, [filteredProducts, safeProductsPage]);

  // Distinct merchants represented in the cart (resolved before fee calculation so we know Seller city/state!)
  const cartMerchants = React.useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        shopName: string;
        location?: string;
        locationState?: string;
        locationMarket?: string;
        pickupAddress?: string;
        pickupNote?: string;
        phone?: string;
      }
    >();
    cart.forEach((c) => {
      const prod = inventory.find((p) => String(p.id) === String(c.productId));
      const shopRow = marketShops.find(
        (s) =>
          (c.merchantId && String(s.id) === String(c.merchantId)) ||
          (c.merchantShopName && String(s.name || '').toLowerCase() === String(c.merchantShopName).toLowerCase())
      );
      const merch = merchants.find((m) => m.id === c.merchantId || m.shopName === c.merchantShopName);
      const mId =
        c.merchantId ||
        prod?.merchantId ||
        (shopRow?.id ? String(shopRow.id) : '') ||
        merch?.id ||
        (c.merchantShopName ? `shop_${c.merchantShopName}` : 'merchant_store');
      const mName =
        c.merchantShopName ||
        prod?.merchantShopName ||
        shopRow?.name ||
        merch?.shopName ||
        'Naznet Verified Store';
      if (!map.has(mId)) {
        const shopLocFallback = [shopRow?.market_name || shopRow?.market, shopRow?.state]
          .filter(Boolean)
          .join(', ');
        map.set(mId, {
          id: mId,
          shopName: mName,
          location:
            prod?.merchantLocation ||
            c.merchantLocation ||
            shopLocFallback ||
            merch?.location ||
            'Jos, Plateau',
          locationState: prod?.locationState || shopRow?.state || merch?.state || undefined,
          locationMarket:
            prod?.locationMarket || shopRow?.market_name || shopRow?.market || merch?.marketName || undefined,
          pickupAddress: prod?.pickupAddress || c.pickupAddress || merch?.pickupAddress || 'Merchant Shop Counter',
          pickupNote: prod?.pickupNote || merch?.pickupNote || 'Open Mon-Sat 8:30 AM - 6:00 PM',
          phone: prod?.merchantPhone || shopRow?.phone || merch?.phone || '',
        });
      }
    });
    return Array.from(map.values());
  }, [cart, inventory, marketShops, merchants]);

  const cartPrimaryMerchant = React.useMemo(() => {
    return cartMerchants[0] || null;
  }, [cartMerchants]);

  // Calculate cart counts, estimated weight, and dynamic Naznet Transport Delivery Fee BEFORE payment
  const cartCount = cart.reduce((sum, item) => sum + safeQuantity(item.quantity, 1), 0);
  const wishlistCount = wishlist.length;

  const cartSubtotal = cart.reduce(
    (sum, item) => sum + safeAmount(item.price, 0) * safeQuantity(item.quantity, 1),
    0
  );

  // Helper: resolve the individual Seller / Available State for any cart item (Multi-Vendor aware)
  const resolveCartItemSellerState = useCallback(
    (item: MarketCartItem, invProd?: MarketProduct): string => {
      // 1. Explicit single-state product sellingLocation (e.g. "Available in Kaduna")
      const rawSellingLoc = String(invProd?.sellingLocation || item.sellingLocation || '').trim();
      if (rawSellingLoc && !isNationwideSellingLocation(rawSellingLoc)) {
        const resolved = resolveNigeriaStateFromSellingLocation(rawSellingLoc, '');
        if (resolved) return resolved;
      }

      // 2. Direct product locationState / shopState
      const directState = String(
        invProd?.locationState || invProd?.shopState || item.locationState || ''
      ).trim();
      if (directState && !isNationwideSellingLocation(directState)) {
        const resolved = resolveNigeriaStateFromSellingLocation(directState, '');
        if (resolved) return resolved;
      }

      // 3. Matched PocketBase shop record
      const matchedShop = marketShops.find(
        (s) =>
          (item.merchantId && String(s.id) === String(item.merchantId)) ||
          (invProd?.merchantId && String(s.id) === String(invProd.merchantId)) ||
          (item.merchantShopName &&
            String(s.name || '').trim().toLowerCase() === item.merchantShopName.trim().toLowerCase())
      );
      if (matchedShop) {
        const shopSelling = String(
          matchedShop.sellingLocation || matchedShop.selling_location || ''
        ).trim();
        if (shopSelling && !isNationwideSellingLocation(shopSelling)) {
          const resolved = resolveNigeriaStateFromSellingLocation(shopSelling, '');
          if (resolved) return resolved;
        }
        const shopSt = String(matchedShop.state || '').trim();
        if (shopSt) {
          const resolved = resolveNigeriaStateFromSellingLocation(shopSt, '');
          if (resolved) return resolved;
        }
      }

      // 4. Fallback: extract Nigerian state from merchant location / pickup address
      const extracted = extractOriginCityAndState({
        shopState: invProd?.locationState || item.locationState || matchedShop?.state,
        shopMarket: invProd?.locationMarket || matchedShop?.market_name || matchedShop?.market,
        shopLocation: invProd?.merchantLocation || item.merchantLocation || matchedShop?.address,
        pickupAddress: invProd?.pickupAddress || item.pickupAddress,
      });
      return extracted.state || '';
    },
    [marketShops]
  );

  // Per-Item Multi-Vendor Delivery Fee Calculation from Admin Delivery Charges Settings ONLY
  // (No Base Distance Fee, no Weight Fee — purely In State vs Nationwide per item based on each item's own Seller State vs Buyer State)
  const deliveryFeeCalc = useMemo(() => {
    const cartInputs = cart.map((c, idx) => {
      const prod = inventory.find((p) => String(p.id) === String(c.productId));
      const itemCat = prod?.category || c.category || 'General Merchandise';
      // Always calculate delivery from the merchant's product type set in Add Product (read-only for customer)
      const validType =
        sanitizeProductTypeForCategory(prod?.productType || c.productType, itemCat) ||
        getDefaultProductTypeForCategory(itemCat);
      const sellerState = resolveCartItemSellerState(c, prod);
      const key = `${c.productId}_${c.selectedVariation || ''}_${idx}`;
      return {
        key,
        productId: c.productId,
        name: c.name,
        qty: safeQuantity(c.quantity, 1),
        productType: validType,
        bagWeight: prod?.bagWeight || c.bagWeight || prod?.size,
        category: itemCat,
        sellerState,
      };
    });

    const multi = calculateMultiVendorCartDelivery(cartInputs, selectedState, adminDeliveryRates);

    return {
      ...multi,
      summaryText: `Total Delivery: ₦${multi.totalDeliveryFee.toLocaleString('en-NG')}`,
    };
  }, [cart, inventory, adminDeliveryRates, selectedState, resolveCartItemSellerState]);

  // Delivery Fee is ₦0 if customer selects "I will pick up myself"!
  // ZERO gateway/service fee for Buyers on Naznet Market — Buyer pays exact product price (+ delivery if selected).
  // Market commission (2%) is deducted from Seller payout (Seller gets 98%, Naznet keeps 2%), shown to Seller ONLY.
  const deliveryFee = deliveryOption === 'pickup' ? 0 : deliveryFeeCalc.totalDeliveryFee;
  const buyerFee = 0;
  const cartTotal = cartSubtotal > 0 ? cartSubtotal + deliveryFee : 0;

  // Real live wallet balance
  const userBalance = Number(currentUserV3?.balance ?? (user as any)?.totalBalance ?? 0);
  const isWalletSufficient = userBalance >= cartTotal;

  // Self-purchase ownership helpers (covers 1 or multiple shops owned by the current user)
  const currentUserPhone = user?.phoneNumber || currentUserV3?.phone || '';

  const isOwnProduct = (product: MarketProduct | null | undefined): boolean => {
    if (!product) return false;
    if (activeAuthUserId && product.sellerOwnerId && String(product.sellerOwnerId) === activeAuthUserId) {
      return true;
    }
    if (product.merchantId && ownedShopIds.has(String(product.merchantId))) {
      return true;
    }
    const merch = merchants.find(
      (m) =>
        (product.merchantId && String(m.id) === String(product.merchantId)) ||
        (product.merchantShopName && m.shopName === product.merchantShopName)
    );
    if (activeAuthUserId && merch?.ownerId && String(merch.ownerId) === activeAuthUserId) {
      return true;
    }
    if (currentUserPhone && product.merchantPhone && isSamePhone(currentUserPhone, product.merchantPhone)) {
      return true;
    }
    for (const ownPhone of ownedShopPhones) {
      if (product.merchantPhone && isSamePhone(ownPhone, product.merchantPhone)) {
        return true;
      }
    }
    return false;
  };

  const isOwnCartItem = (item: MarketCartItem): boolean => {
    if (activeAuthUserId && item.sellerOwnerId && String(item.sellerOwnerId) === activeAuthUserId) {
      return true;
    }
    if (item.merchantId && ownedShopIds.has(String(item.merchantId))) {
      return true;
    }
    const localProd = inventory.find((p) => String(p.id) === String(item.productId));
    if (localProd && isOwnProduct(localProd)) {
      return true;
    }
    const merch = merchants.find(
      (m) =>
        (item.merchantId && String(m.id) === String(item.merchantId)) ||
        (item.merchantShopName && m.shopName === item.merchantShopName)
    );
    if (activeAuthUserId && merch?.ownerId && String(merch.ownerId) === activeAuthUserId) {
      return true;
    }
    return false;
  };

  const findOwnItemsInCart = (): MarketCartItem[] => {
    return cart.filter((item) => isOwnCartItem(item));
  };

  const handleRemoveOwnItemsFromCart = () => {
    const itemsToRemove = selfPurchaseModalItems && selfPurchaseModalItems.length > 0
      ? selfPurchaseModalItems
      : findOwnItemsInCart();
    const removeIds = new Set(itemsToRemove.map((it) => String(it.productId)));
    const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
    for (const pid of removeIds) {
      removeFromMarketCart(pid, uId);
    }
    const updatedCart = getMarketCart(uId);
    setCart(updatedCart);
    setSelfPurchaseModalItems(null);
    setCheckoutError(null);
    if (updatedCart.length === 0) {
      setCheckoutStep('cart');
    }
    showToast('Removed your own shop items from cart');
  };

  // Handle Add to Cart with variation support
  const handleAddToCart = (product: MarketProduct, qty: number = 1, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isOwnProduct(product)) {
      showToast(SELF_PURCHASE_TOAST_MESSAGE);
      return;
    }
    const isUnlim =
      Boolean(product.unlimitedStock) ||
      Boolean(product.isService) ||
      isServiceCategory(product.category);
    const availStock = Math.max(0, Math.round(Number(product.stock ?? 0)));
    const reservedStock = Math.max(0, Math.round(Number(product.reservedStock ?? 0)));
    if (!isUnlim && availStock <= 0) {
      showToast(buildOversellErrorMessage(product.name, 0, reservedStock));
      return;
    }
    const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
    const currentCart = getMarketCart(uId);
    const alreadyInCartQty = currentCart
      .filter((c) => String(c.productId) === String(product.id))
      .reduce((s, c) => s + (Number(c.quantity) || 0), 0);
    const totalRequested = alreadyInCartQty + Math.max(1, Math.round(qty));
    if (!isUnlim && totalRequested > availStock) {
      showToast(buildOversellErrorMessage(product.name, availStock, reservedStock, totalRequested));
      return;
    }
    // Use ONLY the Product Type set by the Merchant in Add Product (never editable by customer)
    const merchantProductType =
      sanitizeProductTypeForCategory(product.productType, product.category) ||
      getDefaultProductTypeForCategory(product.category);
    const merchantBagWeight =
      merchantProductType === 'Bag' ? product.bagWeight || '50kg' : undefined;
    addToMarketCart(
      product,
      qty,
      selectedVariation || product.variations?.[0],
      uId,
      merchantProductType,
      merchantBagWeight
    );
    setCart(getMarketCart(uId));
    showToast(`Added "${product.name.slice(0, 20)}..." to cart`);
  };

  // Handle Toggle Wishlist
  const handleToggleWishlist = (productId: string | number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
    const added = toggleMarketWishlist(productId, uId);
    setWishlist(getMarketWishlist(uId));
    showToast(added ? 'Saved to Wishlist ❤️' : 'Removed from Wishlist');
  };

  // Open Product Detail & fetch full description/specs/images ONLY on click (cached in memory)
  const handleOpenDetail = async (product: MarketProduct) => {
    setSelectedProduct(product);
    setActiveImageIdx(0);
    setDetailQuantity(1);
    setSelectedVariation(product.variations?.[0] || '');

    const detailCacheKey = `product_detail_${product.id}`;
    const cachedDetail = getCachedValue<Partial<MarketProduct>>(detailCacheKey);
    if (cachedDetail) {
      setSelectedProduct((curr) =>
        curr && String(curr.id) === String(product.id) ? { ...curr, ...cachedDetail } : curr
      );
      return;
    }

    try {
      const { data: fullRow } = await supabase
        .from('products')
        .select('id, description, warranty, return_policy, delivery_fee, delivery_type, brand, size, color, tags, images')
        .eq('id', String(product.id))
        .maybeSingle();
      if (fullRow) {
        const patch: Partial<MarketProduct> = {
          description: fullRow.description || product.description,
          warranty: fullRow.warranty || product.warranty,
          returnPolicy: fullRow.return_policy || product.returnPolicy,
          deliveryFee:
            fullRow.delivery_fee !== undefined && fullRow.delivery_fee !== null
              ? Number(fullRow.delivery_fee)
              : product.deliveryFee,
          deliveryType: fullRow.delivery_type || product.deliveryType,
          brand: fullRow.brand || product.brand,
          size: fullRow.size || product.size,
          color: fullRow.color || product.color,
          tags:
            typeof fullRow.tags === 'string'
              ? fullRow.tags
              : Array.isArray(fullRow.tags)
              ? fullRow.tags.join(', ')
              : product.tags,
          images:
            Array.isArray(fullRow.images) && fullRow.images.length > 0
              ? fullRow.images.filter((u: unknown) => typeof u === 'string' && u.trim().length > 0)
              : product.images,
        };
        setCachedValue(detailCacheKey, patch, 300_000);
        setSelectedProduct((curr) =>
          curr && String(curr.id) === String(product.id) ? { ...curr, ...patch } : curr
        );
      }
    } catch {
      // ignore optional detail enrichment
    }
  };

  // Direct Buy Now (requires Login so order & Escrow protection link to user account)
  const handleBuyNow = (product: MarketProduct) => {
    if (
      requireLoginForMarketAction(
        'Sign in or Register to buy products and checkout with Naznet Escrow protection.'
      )
    ) {
      return;
    }
    if (isOwnProduct(product)) {
      showToast(SELF_PURCHASE_TOAST_MESSAGE);
      return;
    }
    const isUnlim =
      Boolean(product.unlimitedStock) ||
      Boolean(product.isService) ||
      isServiceCategory(product.category);
    const availStock = Math.max(0, Math.round(Number(product.stock ?? 0)));
    const reservedStock = Math.max(0, Math.round(Number(product.reservedStock ?? 0)));
    if (!isUnlim && availStock <= 0) {
      showToast(buildOversellErrorMessage(product.name, 0, reservedStock));
      return;
    }
    const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
    const currentCart = getMarketCart(uId);
    const alreadyInCartQty = currentCart
      .filter((c) => String(c.productId) === String(product.id))
      .reduce((s, c) => s + (Number(c.quantity) || 0), 0);
    const totalRequested = alreadyInCartQty + Math.max(1, Math.round(detailQuantity));
    if (!isUnlim && totalRequested > availStock) {
      showToast(buildOversellErrorMessage(product.name, availStock, reservedStock, totalRequested));
      return;
    }
    const merchantProductType =
      sanitizeProductTypeForCategory(product.productType, product.category) ||
      getDefaultProductTypeForCategory(product.category);
    const merchantBagWeight =
      merchantProductType === 'Bag' ? product.bagWeight || '50kg' : undefined;
    addToMarketCart(
      {
        ...product,
        productType: merchantProductType,
        bagWeight: merchantBagWeight,
      },
      detailQuantity,
      selectedVariation || product.variations?.[0],
      uId
    );
    setCart(getMarketCart(uId));
    setSelectedProduct(null);
    setMarketView('cart');
    setCheckoutStep('address');
  };

  // Handle Escrow Order Confirmation
  const handleConfirmOrder = async () => {
    setCheckoutError(null);

    if (
      requireLoginForMarketAction(
        'Sign in or Register to place your order and protect your payment with Naznet Escrow.'
      )
    ) {
      return;
    }

    if (cart.length === 0) {
      setCheckoutError('Your cart is empty');
      return;
    }

    // Self-purchase block before checkout/payment
    const ownItemsInCart = findOwnItemsInCart();
    if (ownItemsInCart.length > 0) {
      setSelfPurchaseModalItems(ownItemsInCart);
      setCheckoutError(SELF_PURCHASE_TOAST_MESSAGE);
      return;
    }

    if (!recipientName.trim()) {
      setCheckoutError('Recipient full name is required');
      return;
    }
    if (!recipientPhone.trim() || recipientPhone.replace(/\D/g, '').length < 10) {
      setCheckoutError('Valid phone number is required');
      return;
    }
    if (deliveryOption === 'delivery') {
      if (!selectedState.trim()) {
        setCheckoutError('Delivery State is required');
        return;
      }
      if (!lgaName.trim()) {
        setCheckoutError('Delivery LGA is required');
        return;
      }
      if (!areaStreet.trim()) {
        setCheckoutError('Area / Street is required for delivery');
        return;
      }
      if (!houseNumber.trim()) {
        setCheckoutError('House Number is required for delivery');
        return;
      }
      if (!landmark.trim()) {
        setCheckoutError('Nearest Landmark is required so our rider can locate you');
        return;
      }
    }

    if (userBalance <= 0 || !isWalletSufficient) {
      setCheckoutError(
        `Insufficient balance - Fund Wallet! Order total is ₦${cartTotal.toLocaleString()} but your Naznet wallet balance is ₦${userBalance.toLocaleString()}.`
      );
      return;
    }

    setIsCheckingOut(true);

    try {
      // 1. Resolve Buyer User ID in PocketBase (optional for Cash on Delivery guest buyers)
      let resolvedBuyerUuid: string | null = null;
      if (currentUserV3?.id && isValidUuid(String(currentUserV3.id))) {
        resolvedBuyerUuid = String(currentUserV3.id);
      } else {
        const cleanPhone = (recipientPhone.trim() || currentUserV3?.phone || '').replace(/\D/g, '');
        if (cleanPhone) {
          const { data: dbUser } = await supabase
            .from('users')
            .select('id, wallet_balance')
            .eq('phone', cleanPhone)
            .maybeSingle();
          if (dbUser?.id) resolvedBuyerUuid = dbUser.id;
        }
      }

      // 2. Fetch real products and their shops from Supabase for all items in cart
      const productIds = cart.map((c) => c.productId);
      const { data: dbProducts } = await supabase
        .from('products')
        .select('*, shops(*)')
        .in('id', productIds);

      const dbProdMap = new Map<string, any>();
      if (dbProducts && Array.isArray(dbProducts)) {
        dbProducts.forEach((p) => dbProdMap.set(String(p.id), p));
      }

      // 2b. Live Stock Verification before Escrow Payment (blocks overselling / out of stock)
      const requestedByProdId = new Map<string, { name: string; qty: number }>();
      for (const item of cart) {
        const key = String(item.productId);
        const prev = requestedByProdId.get(key);
        if (prev) {
          prev.qty += Math.max(1, Number(item.quantity) || 1);
        } else {
          requestedByProdId.set(key, {
            name: item.name,
            qty: Math.max(1, Number(item.quantity) || 1),
          });
        }
      }
      for (const [pid, req] of requestedByProdId.entries()) {
        const dbP = dbProdMap.get(pid);
        if (!dbP) continue;
        if (Boolean(dbP.unlimited_stock) || isServiceCategory(dbP.category)) continue;
        const metrics = computeProductStockMetrics(dbP);
        if (metrics.availableStock <= 0 || req.qty > metrics.availableStock) {
          setCheckoutError(
            buildOversellErrorMessage(
              String(dbP.name || req.name),
              metrics.availableStock,
              metrics.reservedStock,
              req.qty
            )
          );
          setIsCheckingOut(false);
          return;
        }
      }

      // 3. Group cart items strictly by shop
      const groupedByShop: Record<
        string,
        {
          shopId: string;
          shopName: string;
          sellerOwnerId: string | null;
          shopLogo?: string | null;
          shopLocation?: string;
          pickupAddress?: string;
          items: typeof cart;
          subtotal: number;
          deliveryFee: number;
        }
      > = {};

      cart.forEach((item, cartIdx) => {
        const dbP = dbProdMap.get(String(item.productId));
        const localProd = inventory.find((p) => String(p.id) === String(item.productId));
        const merch = merchants.find(
          (m) => m.id === item.merchantId || (item.merchantShopName && m.shopName === item.merchantShopName)
        );

        const resolvedShopName =
          dbP?.shops?.name ||
          item.merchantShopName ||
          localProd?.merchantShopName ||
          merch?.shopName ||
          'Naznet Verified Store';

        const resolvedShopId =
          dbP?.shop_id ||
          dbP?.shops?.id ||
          item.merchantId ||
          localProd?.merchantId ||
          merch?.id ||
          `shop_${resolvedShopName.toLowerCase().replace(/\s+/g, '_')}`;

        const resolvedSellerId = dbP?.shops?.owner_id || dbP?.owner_id || merch?.ownerId || null;

        const groupKey = resolvedShopId;
        if (!groupedByShop[groupKey]) {
          groupedByShop[groupKey] = {
            shopId: resolvedShopId,
            shopName: resolvedShopName,
            sellerOwnerId: resolvedSellerId,
            shopLogo: dbP?.shops?.logo_url || merch?.logoUrl || null,
            shopLocation: dbP?.shops?.market || localProd?.merchantLocation || merch?.location,
            pickupAddress: dbP?.shops?.market || localProd?.pickupAddress || merch?.pickupAddress,
            items: [],
            subtotal: 0,
            deliveryFee: 0,
          };
        }

        const itemLineKey = `${item.productId}_${item.selectedVariation || ''}_${cartIdx}`;
        const itemDeliveryLine = deliveryFeeCalc.byKey[itemLineKey];
        const itemDeliveryFee =
          deliveryOption === 'delivery' ? Math.max(0, Number(itemDeliveryLine?.lineFee || 0)) : 0;

        groupedByShop[groupKey].items.push(item);
        groupedByShop[groupKey].subtotal += safeAmount(item.price, 0) * safeQuantity(item.quantity, 1);
        groupedByShop[groupKey].deliveryFee += itemDeliveryFee;
      });

      const shopGroupsList = Object.values(groupedByShop);

      const confirmedOrdersList: MarketOrder[] = [];

      if (!resolvedBuyerUuid) {
        setCheckoutError('Please login to your Naznet account to pay with your Naznet Wallet.');
        setIsCheckingOut(false);
        return;
      }

      // Live DB Self-Purchase Guard across ALL shops in cart (prevents buying from any own shop)
      const selfOwnedItemsLive: MarketCartItem[] = [];
      for (const group of shopGroupsList) {
        let isGroupOwnedByBuyer =
          (group.sellerOwnerId && String(group.sellerOwnerId) === String(resolvedBuyerUuid)) ||
          ownedShopIds.has(String(group.shopId));

        if (!isGroupOwnedByBuyer && isValidUuid(group.shopId)) {
          const { data: liveShopRow } = await supabase
            .from('shops')
            .select('owner_id, phone')
            .eq('id', group.shopId)
            .maybeSingle();
          if (liveShopRow) {
            if (liveShopRow.owner_id && String(liveShopRow.owner_id) === String(resolvedBuyerUuid)) {
              isGroupOwnedByBuyer = true;
            } else if (
              liveShopRow.phone &&
              (isSamePhone(liveShopRow.phone, currentUserPhone) ||
                isSamePhone(liveShopRow.phone, recipientPhone))
            ) {
              isGroupOwnedByBuyer = true;
            }
          }
        }

        if (isGroupOwnedByBuyer) {
          selfOwnedItemsLive.push(...group.items);
        }
      }

      if (selfOwnedItemsLive.length > 0) {
        setSelfPurchaseModalItems(selfOwnedItemsLive);
        setCheckoutError(SELF_PURCHASE_TOAST_MESSAGE);
        setIsCheckingOut(false);
        return;
      }

      // 3b. ESCROW WALLET ONLY: Verify live PocketBase balance & deduct BEFORE creating orders
      // (Cash on Delivery MUST NOT deduct from buyer wallet)
      const isEscrowPayment = paymentMethod === 'escrow';
      let preEscrowWalletBal = 0;
      let preEscrowHeld = 0;
      let postEscrowWalletBal = 0;
      let escrowWalletDeducted = false;

      if (isEscrowPayment) {
        const [liveUserRow, liveCalcBal] = await Promise.all([
          pbFetchUserRecord(resolvedBuyerUuid!).catch(() => null),
          fetchUserCalculatedBalance(resolvedBuyerUuid!),
        ]);

        const rawUserBal =
          liveUserRow && liveUserRow.wallet_balance !== undefined && liveUserRow.wallet_balance !== null
            ? Number(liveUserRow.wallet_balance)
            : NaN;
        const authoritativeBal = Number.isFinite(liveCalcBal)
          ? liveCalcBal
          : Number.isFinite(rawUserBal)
          ? Math.max(0, rawUserBal)
          : userBalance;

        if (authoritativeBal < cartTotal) {
          setCheckoutError(
            `Insufficient balance. Your balance is ₦${authoritativeBal.toLocaleString()}, but order total is ₦${cartTotal.toLocaleString()}.`
          );
          setIsCheckingOut(false);
          return;
        }

        preEscrowWalletBal = authoritativeBal;
        preEscrowHeld = Math.max(0, Number(liveUserRow?.escrow_held ?? 0) || 0);
        postEscrowWalletBal = Math.max(0, preEscrowWalletBal - cartTotal);
        const nextEscrowHeld = preEscrowHeld + cartTotal;

        const { error: deductErr } = await supabase
          .from('users')
          .update({
            wallet_balance: postEscrowWalletBal,
            escrow_held: nextEscrowHeld,
          })
          .eq('id', resolvedBuyerUuid!);

        if (deductErr) {
          console.error('PocketBase buyer wallet deduction error:', deductErr);
          setCheckoutError(
            `Could not deduct wallet balance: ${deductErr.message || 'Please try again.'}`
          );
          setIsCheckingOut(false);
          return;
        }
        escrowWalletDeducted = true;
      }

      const rollbackEscrowWalletDeduction = async () => {
        if (!escrowWalletDeducted || !resolvedBuyerUuid) return;
        try {
          await supabase
            .from('users')
            .update({
              wallet_balance: preEscrowWalletBal,
              escrow_held: preEscrowHeld,
            })
            .eq('id', resolvedBuyerUuid);
        } catch (rbErr) {
          console.warn('Escrow wallet rollback note:', rbErr);
        }
        escrowWalletDeducted = false;
      };

      // 4. For each shop, create real PocketBase order (auto-generated 15-char id) & generate unique 6-digit Secret Key
      for (let groupIdx = 0; groupIdx < shopGroupsList.length; groupIdx++) {
        const group = shopGroupsList[groupIdx];
        const groupDeliveryFee = deliveryOption === 'delivery' ? group.deliveryFee : 0;
        // ZERO buyer gateway/service fee: Buyer pays exact price (+ delivery if selected)
        const groupBuyerFee = 0;
        // Market Commission: Seller gets 98%, Naznet keeps 2% (e.g. ₦100,000 -> Seller ₦98,000, Naznet ₦2,000)
        const groupAdminCommission = Math.round(group.subtotal * 0.02);
        const groupSellerNetPayout = Math.max(0, group.subtotal - groupAdminCommission);
        const groupTotal = group.subtotal + groupDeliveryFee;
        const secretKey = Math.floor(100000 + Math.random() * 900000).toString();
        const orderNumber = `NZ-${Math.floor(100000 + Math.random() * 900000)}`;

        const totalQty = group.items.reduce((sum, it) => sum + safeQuantity(it.quantity, 1), 0);
        const primaryItem = group.items[0];
        const primaryUnitPrice = safeAmount(primaryItem?.price, groupTotal);

        const orderItemsPayload = group.items.map((it, itIdx) => ({
          product_id: it.productId,
          name: it.name,
          product_name: it.name,
          price: safeAmount(it.price, 0),
          quantity: safeQuantity(it.quantity, 1),
          image: it.image || '',
          category: it.category,
          variation: it.selectedVariation,
          shop_id: group.shopId,
          shop_name: group.shopName,
          seller_id: group.sellerOwnerId,
          buyer_id: resolvedBuyerUuid,
          buyer_name: recipientName.trim(),
          buyer_phone: recipientPhone.trim(),
          reference: orderNumber,
          delivery_option: deliveryOption,
          delivery_location: deliveryOption === 'delivery' ? selectedState : 'Store Pickup',
          delivery_address:
            deliveryOption === 'delivery'
              ? fullAddress.trim()
              : group.pickupAddress || cartPrimaryMerchant?.pickupAddress || 'Store Pickup Counter',
          secret_key: secretKey,
          ...(itIdx === 0
            ? {
                buyerFee: 0,
                buyer_fee: 0,
                sellerFee: groupAdminCommission,
                seller_fee: groupAdminCommission,
                naznetEarnings: groupAdminCommission,
                naznet_earnings: groupAdminCommission,
              }
            : {}),
        }));

        const linkedInvoiceNumber = `INV-${orderNumber}`;
        const orderStatusLabel = 'PENDING ESCROW';
        const dbOrderPayload = {
          buyer_id: resolvedBuyerUuid || null,
          user_id: resolvedBuyerUuid || null,
          customer_id: resolvedBuyerUuid || recipientPhone.trim(),
          seller_id: isValidUuid(group.sellerOwnerId) ? group.sellerOwnerId : null,
          merchant_id: isValidUuid(group.sellerOwnerId) ? group.sellerOwnerId : null,
          shop_id: isValidUuid(group.shopId) ? group.shopId : null,
          vendor_id: isValidUuid(group.shopId) ? group.shopId : null,
          buyer_phone: recipientPhone.trim(),
          customer_phone: recipientPhone.trim(),
          customer_name: recipientName.trim(),
          store_name: group.shopName,
          order_number: orderNumber,
          invoice_number: linkedInvoiceNumber,
          product_name: primaryItem?.name || group.shopName,
          product_image: primaryItem?.image || null,
          quantity: safeQuantity(totalQty, 1),
          unit_price: primaryUnitPrice,
          secret_key: secretKey,
          escrow_code: secretKey,
          escrow_secret_key: secretKey,
          is_claimed: false,
          escrow_claimed: false,
          payment_method: 'Naznet Wallet',
          delivery_option: deliveryOption,
          delivery_location: deliveryOption === 'delivery' ? selectedState : 'Store Pickup',
          delivery_address:
            deliveryOption === 'delivery'
              ? [houseNumber.trim(), areaStreet.trim(), lgaName.trim(), selectedState, landmark.trim()]
                  .filter(Boolean)
                  .join(', ')
              : group.pickupAddress || cartPrimaryMerchant?.pickupAddress || 'Store Pickup Counter',
          subtotal: group.subtotal,
          items_subtotal: group.subtotal,
          shop_earnings: groupSellerNetPayout,
          delivery_fee: groupDeliveryFee,
          deliveryFee: groupDeliveryFee,
          buyer_fee: 0,
          buyerFee: 0,
          seller_fee: groupAdminCommission,
          sellerFee: groupAdminCommission,
          naznet_earnings: groupAdminCommission,
          naznetEarnings: groupAdminCommission,
          total: groupTotal,
          total_amount: groupTotal,
          escrow_total: groupSellerNetPayout,
          escrow_amount: groupSellerNetPayout,
          status: orderStatusLabel,
          items: orderItemsPayload,
        };

        // Insert into PocketBase without manual `id` so PocketBase auto-generates its 15-char id
        const { data: insertedOrder, error: insertErr } = await insertOrderSchemaAdaptive(dbOrderPayload);
        if (insertErr) {
          console.error('Order insert error:', insertErr);
          await rollbackEscrowWalletDeduction();
          if (isSelfPurchaseDbConstraintError(insertErr)) {
            setSelfPurchaseModalItems(group.items);
            setCheckoutError(SELF_PURCHASE_TOAST_MESSAGE);
            showToast(SELF_PURCHASE_TOAST_MESSAGE);
          } else {
            setCheckoutError(`Database order recording error: ${insertErr.message}`);
          }
          setIsCheckingOut(false);
          return;
        }

        const pbOrderId = insertedOrder?.id ? String(insertedOrder.id) : '';

        // INSTANTLY RESERVE STOCK on order creation so other buyers cannot oversell
        try {
          await reserveStockForPendingOrder({
            shopId: isValidUuid(group.shopId) ? group.shopId : null,
            reference: orderNumber,
            altReferences: [pbOrderId, linkedInvoiceNumber].filter(Boolean),
            referenceType: 'order',
            items: group.items.map((it) => ({
              productId: it.productId,
              name: it.name,
              qty: safeQuantity(it.quantity, 1),
            })),
          });
        } catch (reserveErr) {
          console.warn('Non-blocking order stock reservation note:', reserveErr);
        }

        // Hold pending escrow on the shop row with Seller Net Payout (98% after 2% Naznet Market Commission)
        await holdEscrowFundsForNewOrder({
          shopId: isValidUuid(group.shopId) ? group.shopId : null,
          ownerId: isValidUuid(group.sellerOwnerId) ? group.sellerOwnerId : null,
          orderId: pbOrderId || orderNumber,
          amount: groupSellerNetPayout,
          productName: primaryItem?.name || group.shopName,
        });

        // Split Delivery Fee immediately to Naznet Admin Wallet (`naznet_earnings`)
        if (deliveryOption === 'delivery' && groupDeliveryFee > 0) {
          try {
            await recordNaznetDeliveryEarning({
              order: linkedInvoiceNumber,
              deliveryFee: groupDeliveryFee,
              deliveryOption: 'naznet_delivery',
              shop: isValidUuid(group.shopId) ? group.shopId : '',
              shopName: group.shopName,
              customer: resolvedBuyerUuid || '',
              customerName: recipientName.trim(),
              itemsSubtotal: group.subtotal,
              totalPaid: groupTotal,
            });
          } catch (earnErr) {
            console.warn('Non-blocking Naznet delivery earning log note:', earnErr);
          }
        }

        // Also create linked record in invoices so Buyer & Seller share unified Receipt tracking
        try {
          await createInvoiceInSupabase({
            invoice_number: linkedInvoiceNumber,
            shop_id: isValidUuid(group.shopId) ? group.shopId : null,
            seller_id: isValidUuid(group.sellerOwnerId) ? group.sellerOwnerId : null,
            buyer_id: resolvedBuyerUuid || null,
            created_by: resolvedBuyerUuid || null,
            shop_name: group.shopName,
            shop_logo_url: group.shopLogo || null,
            shop_location: group.shopLocation || cartPrimaryMerchant?.location || 'Naznet Verified Market',
            buyer_name: recipientName.trim(),
            buyer_phone: recipientPhone.trim(),
            buyer_address:
              deliveryOption === 'delivery'
                ? fullAddress.trim()
                : group.pickupAddress || cartPrimaryMerchant?.pickupAddress || 'Store Pickup Counter',
            items: group.items.map((it, idx) => ({
              id: `cart_${idx}_${it.productId}`,
              productId: it.productId,
              name: it.name,
              unit: 'Pcs',
              description: it.selectedVariation || '',
              image: it.image || null,
              qty: safeQuantity(it.quantity, 1),
              rate: safeAmount(it.price, 0),
              total: safeAmount(it.price, 0) * safeQuantity(it.quantity, 1),
            })),
            subtotal: group.subtotal,
            discount: 0,
            delivery_type: deliveryOption === 'delivery' ? 'delivery' : 'pickup',
            delivery_fee: groupDeliveryFee,
            buyerFee: 0,
            buyer_fee: 0,
            sellerFee: groupAdminCommission,
            seller_fee: groupAdminCommission,
            naznetEarnings: groupAdminCommission,
            naznet_earnings: groupAdminCommission,
            grand_total: groupTotal,
            amount_paid: groupTotal,
            balance_due: 0,
            payment_method: 'Naznet Wallet',
            status: 'pending_escrow',
            escrow_code: secretKey,
            escrow_status: 'pending',
            escrow_claimed: false,
          });
        } catch (invSyncErr) {
          console.warn('Linked invoice creation note:', invSyncErr);
        }

        // Insert transaction record for Market Wallet order with 98% Seller / 2% Naznet Commission split
        if (resolvedBuyerUuid) {
          const sellerCommission = groupSellerNetPayout;
          const adminCommission = groupAdminCommission;
          const escrowTxPayload: any = {
            user_id: resolvedBuyerUuid,
            buyer_id: resolvedBuyerUuid,
            order_id: pbOrderId || orderNumber,
            user_phone: recipientPhone.trim(),
            type: 'Escrow Held',
            service: group.shopName,
            details: `Market Wallet Payment - ${group.shopName} (${group.items.length} item${group.items.length > 1 ? 's' : ''})`,
            amount: -Math.abs(groupTotal),
            profit: adminCommission,
            provider_cost: sellerCommission,
            status: 'success',
            method: 'Market',
            reference: orderNumber,
            metadata: {
              method: 'Market',
              is_test_mode: false,
              order_status: orderStatusLabel,
              gross_sale: group.subtotal,
              seller_commission: sellerCommission,
              admin_commission: adminCommission,
              commission_rate_pct: 2,
              buyer_fee: groupBuyerFee,
              delivery_fee: groupDeliveryFee,
              shop_id: group.shopId,
              seller_id: group.sellerOwnerId,
            },
          };
          const { error: txErr } = await supabase.from('transactions').insert(escrowTxPayload);

          if (txErr) {
            console.warn('Primary Market Wallet transaction insert failed, retrying with shop_order:', txErr);
            const { error: fallbackTxErr } = await supabase.from('transactions').insert({
              ...escrowTxPayload,
              type: 'shop_order',
              status: 'success',
            });
            if (fallbackTxErr) {
              console.error('Transaction insert error:', fallbackTxErr);
            }
          }
        }

        confirmedOrdersList.push({
          id: orderNumber,
          dbOrderId: pbOrderId || orderNumber,
          buyerId: resolvedBuyerUuid || undefined,
          userId: resolvedBuyerUuid || undefined,
          sellerId: isValidUuid(group.sellerOwnerId) ? group.sellerOwnerId : undefined,
          shopId: isValidUuid(group.shopId) ? group.shopId : undefined,
          customerId: resolvedBuyerUuid || recipientPhone.trim(),
          customerName: recipientName.trim(),
          customerPhone: recipientPhone.trim(),
          merchantId: group.shopId,
          merchantShopName: group.shopName,
          items: orderItemsPayload as any,
          subtotal: group.subtotal,
          deliveryFee: groupDeliveryFee,
          buyerFee: 0,
          sellerFee: groupAdminCommission,
          naznetEarnings: groupAdminCommission,
          total: groupTotal,
          deliveryLocation:
            deliveryOption === 'delivery'
              ? selectedState
              : group.shopLocation || cartPrimaryMerchant?.location || 'Store Pickup',
          address: {
            fullName: recipientName.trim(),
            phone: recipientPhone.trim(),
            state: deliveryOption === 'delivery' ? selectedState : 'Store Pickup',
            lga: deliveryOption === 'delivery' ? lgaName.trim() : 'Pickup Counter',
            fullAddress:
              deliveryOption === 'delivery'
                ? fullAddress.trim()
                : group.pickupAddress || cartPrimaryMerchant?.pickupAddress || 'Store Pickup Counter',
            landmark: landmark.trim() || undefined,
          },
          status: 'Pending' as any,
          paymentMethod: 'wallet',
          trackingNumber: `TRK-${orderNumber}-NAZ`,
          trackingTimeline: [
            {
              status: 'Ordered',
              date: new Date().toLocaleTimeString('en-NG'),
              note: `Naznet Wallet Escrow payment secured (₦${groupTotal.toLocaleString()})`,
              completed: true,
            },
            {
              status: 'Packed',
              date: new Date().toLocaleTimeString('en-NG'),
              note: `Order sent to ${group.shopName} for packaging`,
              completed: true,
            },
            {
              status: 'Shipped',
              date: 'Pending',
              note:
                deliveryOption === 'delivery'
                  ? 'Rider will deliver to your address'
                  : `Collect items at ${group.shopName} counter`,
              completed: false,
            },
          ],
          secretKey: secretKey,
          date: new Date().toLocaleDateString('en-NG'),
          createdAt: new Date().toISOString(),
        });
      }

      // 5. Sync updated PocketBase wallet_balance immediately everywhere (Home, Fund Wallet, Transfer, Easy Buy, Market)
      const buyerId = recipientPhone.trim() || currentUserV3?.phone || currentUserV3?.accountNumber;
      if (isEscrowPayment && resolvedBuyerUuid) {
        const accKey =
          user?.paystack_account_number ||
          user?.virtualAccountWema?.accountNumber ||
          currentUserV3?.accountNumber ||
          currentUserV3?.phone ||
          buyerId;
        if (accKey) updateUserBalance(accKey, postEscrowWalletBal);
        if (currentUserV3?.phone && currentUserV3.phone !== accKey) {
          updateUserBalance(currentUserV3.phone, postEscrowWalletBal);
        }
        try {
          window.dispatchEvent(
            new CustomEvent('naznet_wallet_credited', { detail: { newBalance: postEscrowWalletBal } })
          );
        } catch {
          // ignore
        }
        await fetchSupabaseUserData(resolvedBuyerUuid);
        await fetchUserTransactionsFromSupabase(resolvedBuyerUuid, recipientPhone.trim(), {
          force: true,
        });
      }

      // 7. Clear cart immediately AFTER order creation & payment succeed (all user/guest keys)
      const activeCartUserId =
        currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber || buyerId;
      clearMarketCart(activeCartUserId, [
        buyerId,
        recipientPhone.trim(),
        currentUserV3?.phone,
        currentUserV3?.id,
        currentUserV3?.accountNumber,
        user?.id,
        user?.phoneNumber,
        resolvedBuyerUuid,
      ]);
      setCart([]);

      // 8. Update current user's buyerOrders state immediately (do not persist cross-user orders in localStorage)
      setBuyerOrders((prev) => [...confirmedOrdersList, ...prev]);

      // Invalidate product caches so items hitting 0 stock disappear immediately from Market
      invalidateCachePrefix('market_');
      invalidateCachePrefix('shop_products_');

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
        window.dispatchEvent(new CustomEvent('naznet_market_updated'));
      }

      try {
        confetti({ particleCount: 85, spread: 65, origin: { y: 0.6 } });
      } catch {}

      setIsCheckingOut(false);
      setConfirmedOrders(confirmedOrdersList);
      setConfirmedOrder(confirmedOrdersList[0]);
      setConfirmedSecretKey(confirmedOrdersList[0]?.secretKey || '842913');
      setCheckoutStep('confirmation');
      reloadData({ forceCatalog: true });
    } catch (err: any) {
      console.error('Checkout error:', err);
      setIsCheckingOut(false);
      setCheckoutError(err?.message || 'Failed to complete order. Please try again.');
    }
  };

  const handleCopySecretKey = (key: string, orderId?: string) => {
    navigator.clipboard.writeText(key);
    if (orderId) {
      setCopiedKeysMap((prev) => ({ ...prev, [orderId]: true }));
      setTimeout(() => setCopiedKeysMap((prev) => ({ ...prev, [orderId]: false })), 2500);
    } else {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    }
    showToast(`Secret Key ${key} copied to clipboard!`);
  };

  const handleBuyerConfirmReceived = async (order: MarketOrder) => {
    const targetRowId = order.dbOrderId || order.id;
    if (!targetRowId || confirmingDeliveryOrderId) return;
    if (!isOrderBuyer(order, activeAuthUserId)) {
      showToast('Only the buyer of this order can confirm receipt.');
      return;
    }

    setConfirmingDeliveryOrderId(targetRowId);
    try {
      const res = await confirmDeliveryAndSplitEscrowAtomic({
        orderId: targetRowId,
        confirmedBy: user?.fullName || currentUserV3?.name || activeAuthUserId || 'buyer',
        isAutoConfirm: false,
      });
      if (!res.success) {
        showToast(res.message);
        return;
      }
      showToast(res.message);
      reloadData({ forceCatalog: true });
    } catch (err: any) {
      showToast(err?.message || 'Could not confirm order receipt.');
    } finally {
      setConfirmingDeliveryOrderId(null);
    }
  };

  const handleSubmitDispute = async () => {
    if (!disputeOrder || !disputeReasonText.trim()) return;
    if (!isOrderBuyer(disputeOrder, activeAuthUserId)) {
      showToast('Only the buyer of this order can file a dispute.');
      return;
    }

    const targetRowId = disputeOrder.dbOrderId || disputeOrder.id;
    const dispRes = await disputeDeliveryOrderInSupabase({
      orderId: targetRowId,
      reason: disputeReasonText.trim(),
    });

    if (!dispRes.success) {
      showToast(`Could not submit dispute: ${dispRes.error || 'Unknown error'}`);
      return;
    }

    disputeEscrowOrder(disputeOrder.id, disputeReasonText.trim());
    showToast('Dispute Opened (Kaya bai yi ba). Escrow is FROZEN and will NOT be released.');
    setDisputeOrder(null);
    setDisputeReasonText('');
    reloadData();
  };

  // Buyer Cancel Pending Order -> Refunds Escrow & IMMEDIATELY releases reserved_stock
  const handleConfirmBuyerCancelOrder = async () => {
    if (!cancelOrderTarget || isCancellingOrder) return;
    if (!isOrderBuyer(cancelOrderTarget, activeAuthUserId)) {
      showToast('Only the buyer of this order can cancel it.');
      return;
    }
    const targetRowId = cancelOrderTarget.dbOrderId || cancelOrderTarget.id;
    setIsCancellingOrder(true);
    try {
      const res = await refundEscrow({
        orderId: targetRowId,
        cancelledBy: 'buyer',
        reason: 'Cancelled by buyer before delivery',
      });
      if (!res.success) {
        showToast(res.message);
        return;
      }
      showToast(res.message);
      setCancelOrderTarget(null);
      await fetchSupabaseUserData();
      if (activeAuthUserId) {
        await fetchUserTransactionsFromSupabase(
          activeAuthUserId,
          user?.phoneNumber || currentUserV3?.phone,
          { force: true }
        );
      }
      reloadData({ forceCatalog: true });
    } catch (err: any) {
      showToast(err?.message || 'Could not cancel order.');
    } finally {
      setIsCancellingOrder(false);
    }
  };

  const handleVerifyPinAndRevealKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretKeyPinOrder) return;
    if (!isOrderBuyer(secretKeyPinOrder, activeAuthUserId)) {
      setPinError('Only the buyer of this order can view its Escrow Secret Key.');
      return;
    }
    const cleanPin = enteredPin.trim();
    const correctPin = currentUserV3?.pin || '1234';

    if (cleanPin !== correctPin) {
      setPinError('Incorrect Security PIN. Please try again.');
      return;
    }

    // PIN verified! Log audit event and reveal with 10s countdown
    logSecretKeyView(secretKeyPinOrder.id, currentUserV3);
    setRevealedKeyOrder(secretKeyPinOrder);
    setSecretKeyPinOrder(null);
    setEnteredPin('');
    setPinError(null);
    setRevealCountdown(10);
    setCopiedKey(false);
  };

  return (
    <div
      data-shop-theme={shopTheme}
      className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white font-sans relative selection:bg-[#ff6b00] selection:text-white transition-colors duration-200"
    >
      {/* Phone Status Bar */}
      <PhoneStatusBar dark={!isMilk} />

      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white px-4 py-2 rounded-2xl shadow-xl text-xs font-black flex items-center gap-2 animate-in fade-in slide-in-from-top-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ================= TOP HEADER BAR ================= */}
      <header className="px-3.5 py-2.5 bg-[#130826] border-b border-purple-900/40 sticky top-0 z-30 shadow-md">
        <div className="flex items-center justify-between gap-2">
          {/* Back Button */}
          <button
            onClick={() => {
              if (selectedProduct) {
                setSelectedProduct(null);
              } else if (marketView !== 'shop') {
                setMarketView('shop');
              } else {
                navigateTo(isGuestBuyer ? 'auth' : 'home');
              }
            }}
            className="w-8 h-8 rounded-full bg-purple-900/40 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition active:scale-95 shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {/* Title / Logo */}
          <div
            onClick={() => {
              setSelectedProduct(null);
              setMarketView('shop');
            }}
            className="flex items-center gap-1.5 cursor-pointer flex-1"
          >
            <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-[#ff6b00] to-amber-500 flex items-center justify-center text-white shadow-xs">
              <ShoppingCart className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-1 leading-none">
                <span className="text-xs font-black text-white tracking-tight">Naznet Market</span>
                <span className="text-[8px] bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black px-1.5 py-0.2 rounded-full uppercase tracking-wider flex items-center gap-0.5">
                  <ShieldCheck className="w-2.5 h-2.5" />
                  Escrow
                </span>
              </div>
              <span className="text-[9px] text-amber-300 font-bold block leading-none mt-0.5">
                {isGuestBuyer ? 'Guest Browse • Login to Buy' : 'Multi-Vendor Marketplace'}
              </span>
            </div>
          </div>

          {/* Header Action Icons: Sign In (for guests) / Merchant Portal, Wishlist, Cart & Orders */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isGuestBuyer ? (
              <button
                onClick={() => {
                  savePostLoginRedirect('market', 'Sign in or Register to buy, checkout, and track your Naznet Market orders.');
                  navigateTo('auth');
                }}
                className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white text-[10px] font-black shadow-xs hover:brightness-110 transition cursor-pointer"
              >
                Sign In
              </button>
            ) : (
              <button
                onClick={() => navigateTo(isMerchantUser ? 'merchant_dashboard' : 'merchant_register')}
                className="px-2 py-1 rounded-xl bg-purple-900/60 border border-purple-600/50 text-[10px] font-black text-purple-200 hover:text-white transition flex items-center gap-1 cursor-pointer"
                title={isMerchantUser ? `Open ${userBusinessTheme.navLabel} Dashboard` : 'Become a Vendor on Naznet Market'}
              >
                <UserBusinessIcon className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden xs:inline">{isMerchantUser ? userBusinessTheme.navLabel : 'Become a Vendor'}</span>
              </button>
            )}

            {/* Wishlist Button */}
            <button
              onClick={() => {
                setSelectedProduct(null);
                setMarketView('wishlist');
              }}
              className="relative w-8 h-8 rounded-xl bg-purple-950/70 border border-purple-800/60 flex items-center justify-center text-purple-200 hover:text-white transition active:scale-95"
              title="Wishlist"
            >
              <Heart className={`w-4 h-4 ${wishlistCount > 0 ? 'text-rose-400 fill-rose-500' : ''}`} />
              {wishlistCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-[9px] font-black text-white flex items-center justify-center">
                  {wishlistCount}
                </span>
              )}
            </button>

            {/* QR Camera Scanner Button */}
            <button
              type="button"
              onClick={() => setIsQrScannerOpen(true)}
              className="relative w-8 h-8 rounded-xl bg-[#4F2EBF]/35 hover:bg-[#4F2EBF]/60 border border-[#7C3AED]/70 flex items-center justify-center text-purple-100 hover:text-white transition active:scale-95 cursor-pointer"
              title="Scan Shop QR Code"
              aria-label="Scan Shop QR Code"
            >
              <QrCode className="w-4 h-4 text-purple-100" />
            </button>

            {/* Cart Button */}
            <button
              onClick={() => {
                setSelectedProduct(null);
                setMarketView('cart');
                setCheckoutStep('cart');
              }}
              className="relative w-8 h-8 rounded-xl bg-[#ff6b00]/20 border border-[#ff6b00]/60 flex items-center justify-center text-amber-300 hover:text-white transition active:scale-95"
              title="Cart"
            >
              <ShoppingCart className="w-4 h-4 text-[#ff6b00]" />
              {cartCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-[#ff6b00] text-[9px] font-black text-white flex items-center justify-center shadow-xs animate-bounce">
                  {cartCount}
                </span>
              )}
            </button>

            {/* Orders Icon */}
            <button
              onClick={() => {
                if (
                  requireLoginForMarketAction(
                    'Sign in or Register to view your orders, invoices, and Escrow secret codes.'
                  )
                ) {
                  return;
                }
                setSelectedProduct(null);
                setMarketView('orders');
              }}
              className="relative w-8 h-8 rounded-xl bg-purple-950/70 border border-purple-800/60 flex items-center justify-center text-purple-200 hover:text-white transition active:scale-95"
              title="My Orders & Secret Keys"
            >
              <Package className="w-4 h-4" />
              {myOrders.some((o) => o.escrowStatus === 'pending_delivery') && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping"></span>
              )}
            </button>

            {/* Theme Toggle (Dark Purple <-> Milk Color) */}
            <ShopThemeToggle compact />
          </div>
        </div>

        {/* Search Input Bar */}
        {marketView === 'shop' && (
          <div className="relative mt-2">
            <Search className="w-3.5 h-3.5 text-purple-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products, merchants, Wuse, Terminus..."
              className="w-full bg-[#1e0e38] border border-purple-800/70 rounded-2xl pl-8 pr-8 py-1.5 text-xs text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-purple-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </header>

      {/* ================= MAIN SCROLLABLE CONTENT ================= */}
      <main className="flex-1 overflow-y-auto pb-6">
        {/* VIEW 1: SHOP (Product Grid, Multi-Vendor Market Filters) */}
        {marketView === 'shop' && (
          <div>
            {/* Hero Banner: Compact 2 Cards Side by Side (Fixed 105px height, 50% / 50%) */}
            <div className="px-3 pt-2 pb-1.5">
              <div className="flex flex-row gap-[8px] items-stretch w-full">
                {/* LEFT CARD: 100% ESCROW PROTECTION (Clickable -> Escrow Info) */}
                <button
                  type="button"
                  onClick={() => navigateTo('escrow_info')}
                  className="flex-1 w-1/2 min-w-0 h-[105px] min-h-[105px] max-h-[105px] overflow-hidden rounded-[14px] bg-gradient-to-br from-[#2a134d] via-[#221040] to-[#170a2a] px-[9px] py-[8px] border border-purple-500/40 hover:border-emerald-400/70 shadow-md flex flex-col justify-center text-left cursor-pointer transition active:scale-[0.98]"
                >
                  <div className="flex items-center justify-between gap-1 w-full">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="p-0.5 rounded-md bg-emerald-500/20 text-emerald-400 shrink-0">
                        <ShieldCheck className="w-3 h-3" />
                      </span>
                      <span className="text-[7.5px] sm:text-[9px] font-black uppercase text-emerald-300 tracking-tight leading-none truncate">
                        100% ESCROW PROTECTION
                      </span>
                    </div>
                    <span className="text-[7px] sm:text-[8px] font-bold text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded-full shrink-0 whitespace-nowrap">
                      Secret Key Delivery
                    </span>
                  </div>
                  <p className="mt-1.5 text-[8.5px] sm:text-[9.5px] text-purple-100 leading-[1.2]">
                    Buy from verified merchants across Nigeria. Your money is held in escrow and released <strong className="text-white font-black">ONLY</strong> when you inspect and give your 6-digit Secret Key!
                  </p>
                </button>

                {/* RIGHT CARD: SHOP ANYWHERE IN NIGERIA (Clickable -> Explore Nigeria Directory) */}
                <button
                  type="button"
                  onClick={() => navigateTo('explore_nigeria')}
                  className="flex-1 w-1/2 min-w-0 h-[105px] min-h-[105px] max-h-[105px] relative overflow-hidden rounded-[14px] bg-gradient-to-b from-[#4c12ba] via-[#340b8a] to-[#1e065c] border border-purple-400/30 hover:border-[#ff6b00] shadow-md flex items-center justify-center cursor-pointer transition active:scale-[0.98] group"
                  title="Explore Companies, Factories, Markets & Farms across Nigeria"
                >
                  <img
                    src="/assets/aistudio/Screenshot_20261114-235754_1_f1755ad1.png"
                    alt="Shop Anywhere in Nigeria - Nationwide shopping & delivery"
                    className="w-full h-full object-contain object-center"
                  />
                  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-xs border border-amber-400/50 text-[7.5px] sm:text-[8.5px] font-black text-[#FACC15] flex items-center gap-0.5 shadow-sm group-hover:bg-[#ff6b00] group-hover:text-white transition">
                    <span>Tap to Explore</span>
                    <ChevronRight className="w-2.5 h-2.5" />
                  </span>
                </button>
              </div>
            </div>

            {activeDirectoryShop && (
              <div className="px-3 pb-1.5">
                <div className="px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-emerald-200 truncate">
                    Viewing Store: <strong className="text-white">{activeDirectoryShop.shopName || activeDirectoryShop.businessName}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDirectoryMarketShopTarget(null);
                      setActiveDirectoryShop(null);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-black text-[10px] hover:bg-emerald-500/30 shrink-0 cursor-pointer"
                  >
                    Show All Products
                  </button>
                </div>
              </div>
            )}

            {/* Separate Slim Become a Vendor Bar (Compact 8px padding, Sticky under Hero Cards) */}
            <div className="sticky top-0 z-20 px-3 pb-1.5 bg-[#1a0f2e]/95 backdrop-blur-xs">
              <div className="bg-[#28134a] border border-purple-700/60 rounded-[12px] p-[8px] flex items-center justify-between gap-2 shadow-sm">
                <span className="text-[11px] font-medium text-slate-200 truncate">
                  {isMerchantUser ? `Manage your verified ${userBusinessTheme.shortNoun.toLowerCase()}:` : 'Got a shop, company, factory or farm?'}
                </span>
                <button
                  type="button"
                  onClick={() => navigateTo(isMerchantUser ? 'merchant_dashboard' : 'merchant_register')}
                  className="font-black text-[11px] text-[#F59E0B] hover:text-[#FACC15] flex items-center gap-0.5 shrink-0 cursor-pointer transition active:scale-95"
                >
                  <span>{isMerchantUser ? userBusinessTheme.navLabel : 'Become a Vendor'}</span>
                  <ChevronRight className="w-3.5 h-3.5 stroke-[2.5px]" />
                </button>
              </div>
            </div>

            {/* Business Type Filter Chips: [All] [Market Shop] [Company] [Factory] [Farm] */}
            <div className="px-3 pb-1.5">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
                {(['All', ...BUSINESS_CATEGORY_OPTIONS] as const).map((bizType) => {
                  const isSel = selectedBusinessCategory === bizType;
                  const theme = bizType === 'All' ? null : getBusinessCategoryTheme(bizType);
                  const ChipIcon =
                    bizType === 'Company'
                      ? Building2
                      : bizType === 'Factory'
                      ? Factory
                      : bizType === 'Farm'
                      ? Sprout
                      : bizType === 'Market Shop'
                      ? Store
                      : Sparkles;
                  return (
                    <button
                      key={bizType}
                      type="button"
                      onClick={() => setSelectedBusinessCategory(bizType)}
                      className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-black whitespace-nowrap transition flex items-center gap-1 cursor-pointer active:scale-95 ${
                        isSel
                          ? theme
                            ? theme.chipActiveClass
                            : 'bg-gradient-to-r from-[#AF2EBF] to-purple-600 text-white shadow-sm'
                          : isMilk
                          ? 'bg-[#FFF3DF] text-[#3B2818] border border-[#E7D4BA] hover:bg-[#FDEBD0]'
                          : 'bg-[#23123d] text-purple-200 hover:text-white border border-purple-800/60'
                      }`}
                    >
                      <ChipIcon className="w-3 h-3 shrink-0" />
                      <span>{bizType}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Verified Businesses Strip (Market Shops, Companies, Factories & Farms) */}
            {filteredMarketShops.length > 0 && (
              <div className="px-3 pb-1.5">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-purple-200">
                    {selectedBusinessCategory === 'All'
                      ? 'Verified Businesses'
                      : `Verified ${selectedBusinessCategory === 'Company' ? 'Companies' : selectedBusinessCategory === 'Factory' ? 'Factories' : `${selectedBusinessCategory}s`}`}
                  </span>
                  <span className="text-[9.5px] font-bold text-purple-400">
                    {filteredMarketShops.length} active
                  </span>
                </div>
                <div className="flex items-stretch gap-2 overflow-x-auto scrollbar-none pb-1">
                  {filteredMarketShops.slice(0, 12).map((s) => {
                    const bCat = resolveShopBusinessCategory(s);
                    const bTheme = getBusinessCategoryTheme(bCat);
                    const rcText = formatRcNumberDisplay(resolveShopCacRcNumber(s));
                    const BizIcon =
                      bCat === 'Company'
                        ? Building2
                        : bCat === 'Factory'
                        ? Factory
                        : bCat === 'Farm'
                        ? Sprout
                        : Store;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => openBusinessProfileFromShop(s)}
                        className="w-[152px] shrink-0 p-2 rounded-2xl bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 text-left transition cursor-pointer active:scale-[0.98] flex flex-col justify-between gap-1.5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-purple-900/80 border border-amber-400/50 flex items-center justify-center text-[10px] font-black text-amber-300 shrink-0">
                            {s.logo_url ? (
                              <img
                                src={getThumbnailImageUrl(s.logo_url, { width: 300, quality: 60 })}
                                alt={s.name}
                                loading="lazy"
                                decoding="async"
                                onError={(e) => handleOptimizedImageError(e.currentTarget, s.logo_url)}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              String(s.name || 'S').slice(0, 2).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-black text-white line-clamp-2 leading-tight" title={s.name}>
                              {s.name}
                            </p>
                            {(() => {
                              const cardLocBadge = formatSellingLocationBadge(
                                resolveShopSellingLocation(s, s.state || undefined)
                              );
                              if (!cardLocBadge) {
                                return (
                                  <p className="text-[9px] text-purple-300 truncate leading-tight mt-0.5">
                                    {s.state || s.market_name || s.market || 'Nigeria'}
                                  </p>
                                );
                              }
                              const isNw = isNationwideSellingLocation(
                                resolveShopSellingLocation(s, s.state || undefined)
                              );
                              return (
                                <p
                                  className={`text-[8.5px] font-bold truncate leading-tight mt-0.5 ${
                                    isNw ? 'text-emerald-300' : 'text-sky-300'
                                  }`}
                                  title={cardLocBadge}
                                >
                                  {cardLocBadge}
                                </p>
                              );
                            })()}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          {bCat === 'Market Shop' ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[8px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 truncate max-w-[105px]">
                              <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{s.market_name || s.market || 'Verified'}</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[8px] font-black ${bTheme.badgePillClass}`}
                            >
                              <BizIcon className="w-2.5 h-2.5" />
                              <span>{bTheme.typeBadgeText}</span>
                            </span>
                          )}
                          {rcText && (
                            <span className="text-[8px] font-black text-amber-300 truncate">
                              {rcText}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Selling Location Filter (All 36 States + FCT dropdown + Quick Chips; shows selected location OR Nationwide) */}
            <div className="px-3 pb-1.5 space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="relative flex items-center shrink-0">
                  <MapPin className="w-3 h-3 text-emerald-400 absolute left-2.5 pointer-events-none" />
                  <select
                    aria-label="Filter by selling location"
                    value={selectedMarketLocation}
                    onChange={(e) => setSelectedMarketLocation(e.target.value)}
                    className="pl-7 pr-6 py-1 rounded-xl bg-[#23123d] border border-purple-700/60 text-[10.5px] font-bold text-white focus:outline-none focus:border-[#ff6b00] cursor-pointer"
                  >
                    {BUYER_SELLING_LOCATION_FILTERS.map((loc) => (
                      <option key={loc} value={loc} className="bg-[#170a2a] text-white">
                        {loc === 'All Locations' ? 'All Nigeria' : loc}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5 flex-1">
                  {marketLocations.map((loc) => {
                    const isSel = selectedMarketLocation === loc;
                    return (
                      <button
                        key={loc}
                        onClick={() => setSelectedMarketLocation(loc)}
                        className={`px-2.5 py-1 rounded-xl text-[10px] font-bold whitespace-nowrap transition flex items-center gap-1 active:scale-95 cursor-pointer ${
                          isSel
                            ? 'bg-purple-600 text-white shadow-xs'
                            : 'bg-[#23123d] text-purple-300 hover:text-white border border-purple-800/50'
                        }`}
                      >
                        <MapPin className="w-2.5 h-2.5" />
                        <span>{loc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Category Filter Horizontal Tabs (All + Exact 8 Full Names) */}
            <div className="px-3 pb-2 flex items-center flex-nowrap gap-1.5 overflow-x-auto scrollbar-none">
              {categories.map((cat) => {
                const isSelected = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black whitespace-nowrap shrink-0 transition active:scale-95 cursor-pointer ${
                      isSelected
                        ? isMilk
                          ? 'bg-[#AF2EBF] text-white shadow-sm'
                          : 'bg-[#ff6b00] text-white shadow-sm shadow-orange-950/40'
                        : isMilk
                        ? 'bg-[#FFF3DF] text-[#3B2818] border border-[#E7D4BA] hover:bg-[#FDEBD0]'
                        : 'bg-[#251545] text-purple-300 hover:text-white border border-purple-900/60'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            {/* Results count & Quick Summary */}
            <div className="px-3.5 py-1 flex items-center justify-between text-[10px] text-purple-300">
              <span>Showing {filteredProducts.length} products</span>
              <span className="font-semibold text-emerald-400">🛡️ Free Shop Pickup Available</span>
            </div>

            {/* 2-Column Product Grid or Clean Empty State */}
            {filteredProducts.length === 0 ? (
              <div className="mx-3 my-6 p-8 rounded-3xl bg-[#23143f] border border-purple-800/50 text-center flex flex-col items-center justify-center space-y-3">
                <div className="w-16 h-16 rounded-2xl bg-purple-900/60 text-purple-300 flex items-center justify-center border border-purple-700/50">
                  <Package className="w-8 h-8 stroke-[1.8px]" />
                </div>
                <h3 className="text-sm font-black text-white">
                  No products in Market yet
                </h3>
                <p className="text-xs text-purple-200/80 max-w-xs leading-relaxed">
                  Be the first verified merchant to add products!
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo(isMerchantUser ? 'merchant_dashboard' : 'merchant_register')}
                  className="mt-2 px-5 py-2.5 bg-gradient-to-r from-[#AF2EBF] to-purple-600 hover:from-[#9c23aa] hover:to-purple-700 text-white font-bold text-xs rounded-xl shadow-md shadow-purple-900/40 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <UserBusinessIcon className="w-4 h-4" />
                  <span>{isMerchantUser ? userBusinessTheme.navLabel : 'Become a Vendor'}</span>
                </button>
              </div>
            ) : (
              <div className="p-3 space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  {paginatedProducts.map((prod) => (
                    <MarketProductCard
                      key={prod.id}
                      prod={prod}
                      isSaved={isInMarketWishlist(prod.id)}
                      isOwn={isOwnProduct(prod)}
                      lowStockLimit={settings.lowStockLimit}
                      onOpenDetail={handleOpenDetail}
                      onOpenBusiness={openBusinessProfileFromProduct}
                      onToggleWishlist={handleToggleWishlist}
                      onAddToCart={handleAddToCart}
                      onBookService={(targetProd) => {
                        setServiceBookingSent(false);
                        setServiceBookingNote(
                          `Hi ${targetProd.merchantShopName || 'Vendor'}, I want to book: ${targetProd.name}`
                        );
                        setServiceBookingProduct(targetProd);
                      }}
                      onSelfPurchaseBlocked={() => showToast(SELF_PURCHASE_TOAST_MESSAGE)}
                    />
                  ))}
                </div>

                {totalProductPages > 1 && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-purple-800/50 text-[11px] text-purple-200">
                    <span>
                      Page {safeProductsPage} of {totalProductPages} ({filteredProducts.length} items)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeProductsPage <= 1}
                        onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-xl bg-purple-900/60 hover:bg-purple-800/80 border border-purple-600/50 text-purple-100 font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safeProductsPage >= totalProductPages}
                        onClick={() => setProductsPage((p) => Math.min(totalProductPages, p + 1))}
                        className="px-3 py-1.5 rounded-xl bg-purple-900/60 hover:bg-purple-800/80 border border-purple-600/50 text-purple-100 font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}

                {hasMoreProducts && (
                  <button
                    type="button"
                    disabled={isLoadingMoreProducts}
                    onClick={() => fetchMarketCatalogPage(productsOffset, true, true)}
                    className="w-full py-2.5 rounded-2xl bg-purple-900/60 hover:bg-purple-800/80 border border-purple-600/50 text-purple-100 text-xs font-black transition cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingMoreProducts ? 'Loading more products...' : 'Load More Products'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: CART & CHECKOUT PAGE (With Delivery Option & Escrow) */}
        {marketView === 'cart' && (
          <div className="p-3 space-y-4">
            {/* Header info */}
            <div className="p-3 rounded-2xl bg-[#23143f] border border-purple-800/50 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black text-white flex items-center gap-1.5">
                  <ShoppingCart className="w-4 h-4 text-[#ff6b00]" />
                  <span>Shopping Cart ({cartCount} items)</span>
                </h3>
                <p className="text-[10px] text-purple-300 mt-0.5">Escrow-backed direct wallet checkout</p>
              </div>
              {cart.length > 0 && (
                <button
                  onClick={() => {
                    const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
                    clearMarketCart(uId, [user?.id, user?.phoneNumber, recipientPhone.trim()]);
                    setCart([]);
                  }}
                  className="text-[10px] text-rose-400 hover:text-rose-300 font-bold"
                >
                  Clear Cart
                </button>
              )}
            </div>

            {checkoutStep === 'confirmation' && (confirmedOrders.length > 0 || confirmedOrder) ? (
              /* Step 3: Confirmation Screen with Big Secret Key Box (rendered even though cart is now empty!) */
              <div className="text-center py-4 space-y-4 bg-[#23143f] p-4 rounded-3xl border border-emerald-500/40">
                <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4 className="text-base font-black text-white">
                  {confirmedOrders.length > 1
                    ? `Orders Paid & Split! (${confirmedOrders.length} Separate Escrow Orders)`
                    : 'Order Paid & Escrow Protected!'}
                </h4>
                <p className="text-xs text-purple-200">
                  {confirmedOrders.length > 1
                    ? `Your cart contained items from ${confirmedOrders.length} different stores. Each store has received a separate order with its OWN unique 6-digit Secret Key!`
                    : `Your order #${confirmedOrder?.id} has been secured from your wallet.`}
                </p>

                {/* Render EACH confirmed order with its own Secret Key box! */}
                <div className="space-y-4">
                  {(confirmedOrders.length > 0 ? confirmedOrders : [confirmedOrder!]).map((ord) => {
                    const orderKey = ord.secretKey || confirmedSecretKey || '842913';
                    const isCopied = copiedKeysMap[ord.id] || copiedKey;
                    return (
                      <div
                        key={ord.id}
                        className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/20 via-purple-950 to-slate-950 border-2 border-amber-400/80 shadow-2xl space-y-3 text-center"
                      >
                        <div className="flex items-center justify-between text-xs pb-2 border-b border-amber-400/30">
                          <span className="font-mono font-black text-amber-300 text-sm">#{ord.id}</span>
                          <span className="font-bold text-white bg-purple-900/60 px-2.5 py-0.5 rounded-full text-[11px] border border-purple-700/60">
                            {ord.merchantShopName}
                          </span>
                        </div>

                        {/* Items in this merchant order */}
                        <div className="text-left text-xs bg-black/30 p-2.5 rounded-xl border border-purple-800/50 space-y-1">
                          <span className="text-[10px] text-purple-300 font-bold block mb-0.5 uppercase tracking-wide">
                            Items from {ord.merchantShopName}:
                          </span>
                          {ord.items.map((it, iIdx) => {
                            const itemQty = safeQuantity(it.quantity, 1);
                            const itemTotal = safeAmount(it.price, 0) * itemQty;
                            return (
                              <div key={iIdx} className="flex justify-between text-purple-200">
                                <span>{itemQty}x {it.name}</span>
                                <span className="font-bold text-white">₦{itemTotal.toLocaleString('en-NG')}</span>
                              </div>
                            );
                          })}
                          {safeAmount(ord.deliveryFee, 0) > 0 && (
                            <div className="flex justify-between text-purple-200 pt-0.5">
                              <span>Delivery Fee:</span>
                              <span className="font-bold text-amber-300">
                                ₦{safeAmount(ord.deliveryFee, 0).toLocaleString('en-NG')}
                              </span>
                            </div>
                          )}
                          {resolveRecordBuyerFee(ord) > 0 && (
                            <div className="flex justify-between text-purple-200">
                              <span>Buyer Fee:</span>
                              <span className="font-bold text-amber-300">
                                ₦{resolveRecordBuyerFee(ord).toLocaleString('en-NG')}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between pt-1 border-t border-purple-800/60 font-bold">
                            <span className="text-purple-300">Total Paid (Escrow):</span>
                            <span className="text-emerald-400 font-black">
                              ₦{safeAmount(ord.totalAmount ?? ord.total, 0).toLocaleString('en-NG')}
                            </span>
                          </div>
                        </div>

                        <span className="text-[10px] font-black uppercase text-amber-300 tracking-wider flex items-center justify-center gap-1">
                          <KeyRound className="w-3.5 h-3.5" />
                          SECRET KEY FOR {(ord.merchantShopName || 'MERCHANT').toUpperCase()}
                        </span>

                        <div className="text-3xl font-mono font-black text-white tracking-[0.25em] py-1.5 bg-black/60 rounded-xl border border-amber-500/40">
                          {orderKey}
                        </div>

                        <button
                          onClick={() => handleCopySecretKey(orderKey, ord.id)}
                          className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition flex items-center justify-center gap-1.5 mx-auto active:scale-95 cursor-pointer shadow-md"
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{isCopied ? 'Secret Key Copied!' : `Copy Key (${ord.merchantShopName || 'Merchant'})`}</span>
                        </button>

                        <div className="p-2 rounded-xl bg-purple-950/80 border border-purple-800 text-[10px] text-purple-200 text-left">
                          <span className="font-bold text-amber-300 block mb-0.5">⚠️ INSTRUCTIONS:</span>
                          Show this 6-digit Secret Key to <strong>{ord.merchantShopName || 'the merchant'}</strong> ONLY AFTER you receive and inspect their item(s). When the merchant enters this key, their ₦{safeAmount(ord.subtotal ?? ord.escrowAmount ?? ord.total, 0).toLocaleString('en-NG')} shop escrow funds will be released to them.
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => {
                      setCheckoutStep('cart');
                      setConfirmedOrder(null);
                      setConfirmedOrders([]);
                      setMarketView('orders');
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-[#ff6b00] text-white text-xs font-black shadow-md hover:brightness-110 cursor-pointer"
                  >
                    View in My Orders
                  </button>
                  <button
                    onClick={() => {
                      setCheckoutStep('cart');
                      setConfirmedOrder(null);
                      setConfirmedOrders([]);
                      setMarketView('shop');
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-purple-950 text-purple-300 text-xs font-bold hover:text-white cursor-pointer"
                  >
                    Continue Shopping
                  </button>
                </div>
              </div>
            ) : cart.length === 0 ? (
              /* Empty Cart State */
              <div className="p-8 text-center bg-[#23143f]/60 rounded-3xl border border-purple-900/40 space-y-3">
                <ShoppingCart className="w-12 h-12 text-[#ff6b00]/50 mx-auto" />
                <h4 className="text-sm font-black text-white">Your Cart is Empty</h4>
                <p className="text-xs text-purple-300">Browse verified merchants and choose your items!</p>
                <button
                  onClick={() => {
                    setCheckoutStep('cart');
                    setMarketView('shop');
                  }}
                  className="px-5 py-2.5 rounded-2xl bg-[#ff6b00] text-white text-xs font-black shadow-md hover:brightness-110 active:scale-95"
                >
                  Explore Naznet Market
                </button>
              </div>
            ) : checkoutStep === 'cart' ? (
              /* Step 1: Cart Items List & Summary */
              <div className="space-y-3">
                {/* Cart Items */}
                <div className="space-y-2">
                  {cart.map((item, cartIdx) => {
                    const itemIsOwnShop = isOwnCartItem(item);
                    const itemKey = `${item.productId}_${item.selectedVariation || ''}_${cartIdx}`;
                    const itemDeliveryLine = deliveryFeeCalc.byKey[itemKey];
                    return (
                    <div
                      key={itemKey}
                      className={`p-2.5 bg-[#23143f] rounded-2xl border flex items-start gap-3 ${
                        itemIsOwnShop ? 'border-rose-500/70 bg-rose-950/20' : 'border-purple-800/40'
                      }`}
                    >
                      <img
                        src={getThumbnailImageUrl(item.image, { width: 300, quality: 60 })}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => handleOptimizedImageError(e.currentTarget, item.image)}
                        className="w-16 h-16 rounded-xl object-cover shrink-0 bg-purple-950"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 text-[9px] text-amber-300 font-bold truncate">
                            <Store className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{item.merchantShopName || 'Naznet Store'}</span>
                          </div>
                          {itemIsOwnShop && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[8px] font-black uppercase">
                              Your Shop
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-bold text-white truncate">{item.name}</h4>
                        {item.selectedVariation && (
                          <span className="text-[10px] text-purple-300 block">
                            Option: <strong>{item.selectedVariation}</strong>
                          </span>
                        )}
                        {(() => {
                          const invProd = inventory.find((p) => String(p.id) === String(item.productId));
                          const itemCat = invProd?.category || item.category || 'General Merchandise';
                          const merchantType =
                            sanitizeProductTypeForCategory(invProd?.productType || item.productType, itemCat) ||
                            getDefaultProductTypeForCategory(itemCat);
                          const merchantBagSize =
                            merchantType === 'Bag' ? invProd?.bagWeight || item.bagWeight || '' : '';
                          return (
                            <span className="text-[10px] text-slate-400 block mt-0.5 select-none pointer-events-none">
                              {merchantType}
                              {merchantBagSize ? ` • ${merchantBagSize}` : ''}
                            </span>
                          );
                        })()}
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-xs font-black text-amber-300">
                            ₦{item.price.toLocaleString()}
                            <span className="text-[10px] font-medium text-purple-300"> / unit</span>
                          </span>
                          <span className="text-[11px] font-bold text-white tabular-nums">
                            ₦{(item.price * item.quantity).toLocaleString()}
                          </span>
                        </div>
                        {deliveryOption === 'delivery' && itemDeliveryLine && (
                          <div className="mt-1 px-2 py-1 rounded-lg bg-[#180a2b] border border-purple-900/60 flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-amber-300 font-semibold leading-snug">
                              {item.name} - Delivery: ₦{itemDeliveryLine.unitRate.toLocaleString('en-NG')} ({itemDeliveryLine.routeBadge})
                            </span>
                            {itemDeliveryLine.qty > 1 && (
                              <span className="font-black text-white shrink-0 tabular-nums">
                                ×{itemDeliveryLine.qty} = ₦{itemDeliveryLine.lineFee.toLocaleString('en-NG')}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Quantity Controls */}
                        <div className="flex items-center justify-between mt-1.5">
                          <div className="flex items-center gap-2 bg-[#170a2a] px-2 py-1 rounded-xl border border-purple-900/60">
                            <button
                              onClick={() => {
                                const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
                                updateMarketCartQty(item.productId, item.quantity - 1, uId);
                                setCart(getMarketCart(uId));
                              }}
                              className="w-5 h-5 rounded-md bg-purple-900/60 text-purple-300 hover:text-white flex items-center justify-center font-bold cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="text-xs font-black text-white px-1">{item.quantity}</span>
                            <button
                              onClick={() => {
                                const invProd = inventory.find((p) => String(p.id) === String(item.productId));
                                if (invProd) {
                                  const isUnlim =
                                    Boolean(invProd.unlimitedStock) ||
                                    Boolean(invProd.isService) ||
                                    isServiceCategory(invProd.category);
                                  const avail = Math.max(0, Math.round(Number(invProd.stock ?? 0)));
                                  const reserved = Math.max(0, Math.round(Number(invProd.reservedStock ?? 0)));
                                  const nextQty = item.quantity + 1;
                                  if (!isUnlim && (avail <= 0 || nextQty > avail)) {
                                    showToast(buildOversellErrorMessage(invProd.name, avail, reserved, nextQty));
                                    return;
                                  }
                                }
                                const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
                                updateMarketCartQty(item.productId, item.quantity + 1, uId);
                                setCart(getMarketCart(uId));
                              }}
                              className="w-5 h-5 rounded-md bg-purple-900/60 text-purple-300 hover:text-white flex items-center justify-center font-bold cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <button
                            onClick={() => {
                              const uId = currentUserV3?.phone || currentUserV3?.id || currentUserV3?.accountNumber;
                              removeFromMarketCart(item.productId, uId);
                              setCart(getMarketCart(uId));
                            }}
                            className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                            title="Remove"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* MANDATORY DELIVERY OPTION SELECTOR */}
                <div className="p-3 bg-[#23143f] rounded-2xl border border-purple-800/50 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-white flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#ff6b00]" />
                      <span>Naznet Transport • Delivery Option</span>
                    </span>
                    <span className="text-[10px] font-bold text-emerald-400">Escrow Protected</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {/* Option 1: Delivery to my location */}
                    <button
                      type="button"
                      onClick={() => setDeliveryOption('delivery')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        deliveryOption === 'delivery'
                          ? 'bg-[#2f1854] border-[#ff6b00] ring-1 ring-[#ff6b00]'
                          : 'bg-[#180a2b] border-purple-900/70 text-purple-300 hover:border-purple-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-black text-white leading-tight">Delivery to my location</span>
                        <Truck className={`w-3.5 h-3.5 shrink-0 ${deliveryOption === 'delivery' ? 'text-[#ff6b00]' : 'text-purple-400'}`} />
                      </div>
                      <p className="text-[10px] text-purple-300 mt-1">
                        {deliveryFeeCalc.summaryLabel}
                      </p>
                      <span className="text-[10px] font-black text-amber-300 block mt-1">
                        +₦{deliveryFeeCalc.totalDeliveryFee.toLocaleString('en-NG')}
                      </span>
                    </button>

                    {/* Option 2: I will pick up myself (FREE) */}
                    <button
                      type="button"
                      onClick={() => setDeliveryOption('pickup')}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        deliveryOption === 'pickup'
                          ? 'bg-emerald-950/60 border-emerald-500 ring-1 ring-emerald-500'
                          : 'bg-[#180a2b] border-purple-900/70 text-purple-300 hover:border-purple-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-black text-white leading-tight">I will pick up myself</span>
                        <Store className={`w-3.5 h-3.5 shrink-0 ${deliveryOption === 'pickup' ? 'text-emerald-400' : 'text-purple-400'}`} />
                      </div>
                      <p className="text-[10px] text-purple-300 mt-1">
                        Collect directly at seller shop
                      </p>
                      <span className="text-[10px] font-black text-emerald-400 block mt-1">
                        FREE (₦0 Delivery Fee)
                      </span>
                    </button>
                  </div>

                  {/* If Pickup Selected: Display Shop Details */}
                  {deliveryOption === 'pickup' && cartPrimaryMerchant && (
                    <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-[11px] space-y-1 text-emerald-200">
                      <div className="flex items-center gap-1 font-bold text-emerald-300">
                        <Store className="w-3.5 h-3.5" />
                        <span>Pickup Location: {cartPrimaryMerchant.shopName}</span>
                      </div>
                      <p className="text-white text-xs font-medium">📍 {cartPrimaryMerchant.pickupAddress}</p>
                      <p className="text-[10px] text-emerald-300/80">ℹ️ {cartPrimaryMerchant.pickupNote}</p>
                      {cartPrimaryMerchant.phone && (
                        <p className="text-[10px] text-purple-300 font-mono">Contact: {cartPrimaryMerchant.phone}</p>
                      )}
                    </div>
                  )}

                  {/* If Delivery Selected: Quick State + LGA preview for instant Delivery Fee calculation */}
                  {deliveryOption === 'delivery' && (
                    <div className="space-y-2 pt-1">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-purple-300 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-[#ff6b00]" />
                            <span>Your State (36 + FCT)</span>
                          </label>
                          <select
                            value={selectedState}
                            onChange={(e) => {
                              const nextSt = e.target.value;
                              setSelectedState(nextSt);
                              const lgas = NIGERIA_STATE_LGAS[nextSt] || [];
                              setLgaName(lgas[0] || nextSt);
                            }}
                            className="w-full bg-[#1b0d33] border border-purple-800/80 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#ff6b00] cursor-pointer"
                          >
                            {NIGERIA_ALL_STATES.map((st) => (
                              <option key={st} value={st} className="bg-[#1b0d33] text-white">
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-purple-300">Your LGA / City</label>
                          <select
                            value={
                              (NIGERIA_STATE_LGAS[selectedState] || []).includes(lgaName)
                                ? lgaName
                                : (NIGERIA_STATE_LGAS[selectedState] || [])[0] || ''
                            }
                            onChange={(e) => setLgaName(e.target.value)}
                            className="w-full bg-[#1b0d33] border border-purple-800/80 rounded-xl px-2.5 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#ff6b00] cursor-pointer"
                          >
                            {(NIGERIA_STATE_LGAS[selectedState] || [selectedState]).map((lga) => (
                              <option key={lga} value={lga} className="bg-[#1b0d33] text-white">
                                {lga}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-[#180a2b] border border-amber-500/30 text-[11px] space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-amber-300">{deliveryFeeCalc.summaryText}</span>
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-purple-900/80 text-purple-200 font-bold shrink-0">
                            {deliveryFeeCalc.summaryLabel}
                          </span>
                        </div>
                        {deliveryFeeCalc.lines && deliveryFeeCalc.lines.length > 0 && (
                          <div className="space-y-1 pt-1 border-t border-purple-900/60">
                            {deliveryFeeCalc.lines.map((line) => (
                              <div
                                key={line.key}
                                className="flex items-center justify-between text-[10px] text-purple-200 gap-2"
                              >
                                <span className="leading-snug">
                                  {line.displayText}
                                  {line.qty > 1 ? ` × ${line.qty}` : ''}
                                </span>
                                <span className="font-bold text-white shrink-0 tabular-nums">
                                  ₦{line.lineFee.toLocaleString('en-NG')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Price Breakdown */}
                <div className="p-3 bg-[#23143f] rounded-2xl border border-purple-800/50 space-y-2 text-xs">
                  <div className="flex justify-between text-purple-300">
                    <span>Product Total:</span>
                    <span className="font-bold text-white">₦{cartSubtotal.toLocaleString('en-NG')}</span>
                  </div>
                  <div className="flex justify-between text-purple-300">
                    <span>
                      {deliveryOption === 'pickup'
                        ? 'Delivery Fee (Self Pickup):'
                        : 'Total Delivery:'}
                    </span>
                    <span className={`font-bold ${deliveryFee === 0 ? 'text-emerald-400 font-black' : 'text-amber-300'}`}>
                      {deliveryFee === 0 ? 'FREE (₦0)' : `₦${deliveryFee.toLocaleString('en-NG')}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-purple-300">
                    <span>Gateway Fee:</span>
                    <span className="font-bold text-emerald-400">FREE (₦0)</span>
                  </div>
                  <div className="flex justify-between text-sm font-black pt-2 border-t border-purple-900/50 text-white">
                    <span>Total to Pay (Escrow):</span>
                    <span className="text-amber-400">₦{cartTotal.toLocaleString('en-NG')}</span>
                  </div>
                </div>

                {/* Proceed Button */}
                <button
                  onClick={() => {
                    if (
                      requireLoginForMarketAction(
                        'Sign in or Register to proceed to checkout and pay securely with Naznet Escrow.'
                      )
                    ) {
                      return;
                    }
                    const ownItems = findOwnItemsInCart();
                    if (ownItems.length > 0) {
                      setSelfPurchaseModalItems(ownItems);
                      return;
                    }
                    setCheckoutStep('address');
                  }}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white text-xs font-black shadow-lg shadow-orange-950/40 hover:brightness-110 active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>
                    {isGuestBuyer
                      ? 'Sign In to Proceed to Checkout'
                      : `Proceed to ${deliveryOption === 'pickup' ? 'Pickup Confirmation' : 'Delivery Address Form'}`}
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
              /* Step 2: Delivery Address Form & Escrow Checkout */
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#23143f] border border-purple-800/50 flex items-center justify-between">
                  <span className="text-xs font-black text-white">
                    {deliveryOption === 'pickup' ? 'Store Pickup Details' : 'Delivery Address & Escrow'}
                  </span>
                  <button
                    onClick={() => setCheckoutStep('cart')}
                    className="text-[10px] text-purple-400 hover:text-white cursor-pointer"
                  >
                    ← Back to Cart
                  </button>
                </div>

                {checkoutError && (
                  <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{checkoutError}</span>
                  </div>
                )}

                {/* Form fields */}
                <div className="p-3.5 bg-[#23143f] rounded-2xl border border-purple-800/50 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="font-bold text-purple-300">Buyer Full Name *</label>
                      <input
                        type="text"
                        required
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        placeholder="e.g. Aisha Bello"
                        className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-3 py-2 text-white placeholder-purple-500 focus:outline-none focus:border-[#ff6b00]"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-purple-300">Phone Number *</label>
                      <input
                        type="tel"
                        required
                        value={recipientPhone}
                        onChange={(e) => setRecipientPhone(e.target.value)}
                        placeholder="e.g. 08078920346"
                        className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-3 py-2 text-white placeholder-purple-500 focus:outline-none focus:border-[#ff6b00]"
                      />
                    </div>
                  </div>

                  {deliveryOption === 'delivery' ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="font-bold text-purple-300">State (36 States + FCT) *</label>
                          <select
                            required
                            value={selectedState}
                            onChange={(e) => {
                              const nextSt = e.target.value;
                              setSelectedState(nextSt);
                              const lgas = NIGERIA_STATE_LGAS[nextSt] || [];
                              setLgaName(lgas[0] || nextSt);
                            }}
                            className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                          >
                            {NIGERIA_ALL_STATES.map((st) => (
                              <option key={st} value={st} className="bg-[#170a2a] text-white">
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="font-bold text-purple-300">LGA *</label>
                          <select
                            required
                            value={
                              (NIGERIA_STATE_LGAS[selectedState] || []).includes(lgaName)
                                ? lgaName
                                : (NIGERIA_STATE_LGAS[selectedState] || [])[0] || ''
                            }
                            onChange={(e) => setLgaName(e.target.value)}
                            className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                          >
                            {(NIGERIA_STATE_LGAS[selectedState] || [selectedState]).map((lga) => (
                              <option key={lga} value={lga} className="bg-[#170a2a] text-white">
                                {lga}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-1 space-y-1">
                          <label className="font-bold text-purple-300">House No. *</label>
                          <input
                            type="text"
                            required
                            value={houseNumber}
                            onChange={(e) => {
                              setHouseNumber(e.target.value);
                              setFullAddress(`${e.target.value} ${areaStreet}`.trim());
                            }}
                            placeholder="No. 14"
                            className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-2.5 py-2 text-white placeholder-purple-500 focus:outline-none focus:border-[#ff6b00]"
                          />
                        </div>

                        <div className="col-span-2 space-y-1">
                          <label className="font-bold text-purple-300">Area / Street *</label>
                          <input
                            type="text"
                            required
                            value={areaStreet}
                            onChange={(e) => {
                              setAreaStreet(e.target.value);
                              setFullAddress(`${houseNumber} ${e.target.value}`.trim());
                            }}
                            placeholder="e.g. Rayfield Road, Jos"
                            className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-3 py-2 text-white placeholder-purple-500 focus:outline-none focus:border-[#ff6b00]"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-purple-300">Landmark *</label>
                        <input
                          type="text"
                          required
                          value={landmark}
                          onChange={(e) => setLandmark(e.target.value)}
                          placeholder="e.g. Opposite Police Outpost / Beside Central Mosque"
                          className="w-full bg-[#170a2a] border border-purple-800/60 rounded-xl px-3 py-2 text-white placeholder-purple-500 focus:outline-none focus:border-[#ff6b00]"
                        />
                      </div>

                      {/* Live Per-Item Delivery Fee Summary BEFORE Payment */}
                      <div className="p-2.5 rounded-xl bg-[#180a2b] border border-amber-500/40 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] gap-2">
                          <span className="font-black text-amber-300">{deliveryFeeCalc.summaryText}</span>
                          <span className="text-[10px] font-bold text-purple-300 shrink-0">{deliveryFeeCalc.summaryLabel}</span>
                        </div>
                        {deliveryFeeCalc.lines.length > 0 && (
                          <div className="space-y-1 pt-1 border-t border-purple-900/50 text-[10px] text-purple-200">
                            {deliveryFeeCalc.lines.map((ln) => (
                              <div key={ln.key} className="flex items-center justify-between gap-2">
                                <span className="leading-snug">
                                  {ln.displayText}
                                  {ln.qty > 1 ? ` × ${ln.qty}` : ''}
                                </span>
                                <span className="font-bold text-amber-300 shrink-0 tabular-nums">
                                  ₦{ln.lineFee.toLocaleString('en-NG')}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    /* Store Pickup summary card */
                    <div className="p-3 rounded-xl bg-purple-950/60 border border-purple-800 text-xs space-y-2">
                      <div className="flex items-center gap-1.5 text-amber-300 font-bold">
                        <Store className="w-4 h-4" />
                        <span>Pickup at {cartMerchants.length > 1 ? `${cartMerchants.length} Merchant Stores:` : 'Merchant Store:'}</span>
                      </div>
                      <div className="space-y-1.5">
                        {cartMerchants.map((m) => (
                          <div key={m.id} className="p-2 rounded-lg bg-purple-900/40 border border-purple-800/60 text-[11px]">
                            <p className="text-white font-bold">{m.shopName}</p>
                            <p className="text-purple-300">📍 {m.pickupAddress}</p>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-emerald-400">✅ ₦0 Delivery Fee applies (Free In-Store Pickup)</p>
                    </div>
                  )}
                </div>

                {/* Naznet Wallet Payment Box ONLY (No Cash on Delivery / Manual Payment) */}
                <div
                  className={`p-3.5 rounded-2xl border ${
                    isWalletSufficient && userBalance > 0
                      ? 'bg-emerald-950/40 border-emerald-500/50'
                      : 'bg-rose-950/40 border-rose-500/50'
                  } space-y-2 text-xs`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-purple-300" />
                      <span className="font-bold text-purple-200">Naznet Wallet Balance:</span>
                    </div>
                    <span className="font-black text-white text-sm">
                      ₦{userBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="space-y-1 pt-1 border-t border-purple-900/50 text-[11px]">
                    <div className="flex items-center justify-between text-purple-300">
                      <span>Product Total (Seller):</span>
                      <span className="font-bold text-white">₦{cartSubtotal.toLocaleString('en-NG')}</span>
                    </div>
                    <div className="flex items-center justify-between text-purple-300">
                      <span>
                        {deliveryOption === 'delivery'
                          ? 'Total Delivery:'
                          : 'Delivery Fee (Pickup):'}
                      </span>
                      <span className="font-bold text-amber-300">
                        {deliveryFee === 0 ? '₦0' : `₦${deliveryFee.toLocaleString('en-NG')}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-purple-300">
                      <span>Gateway Fee:</span>
                      <span className="font-bold text-emerald-400">FREE (₦0)</span>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-purple-900/50 text-xs">
                      <span className="font-bold text-white">Total:</span>
                      <span className="font-black text-amber-300">₦{cartTotal.toLocaleString('en-NG')}</span>
                    </div>
                  </div>

                  {cartMerchants.length > 1 && (
                    <div className="p-2 rounded-xl bg-purple-950 border border-purple-700/60 text-[10px] text-amber-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                      <span>
                        Multi-Vendor Cart: <strong>{cartMerchants.length} separate orders</strong> will be created per store.
                      </span>
                    </div>
                  )}

                  <div className="p-2 rounded-xl bg-purple-900/40 border border-purple-700/50 flex items-center gap-2 text-[10px] text-purple-200">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      Paid directly from your Naznet Wallet • 100% Escrow Protected with your 6-digit Secret Key.
                    </span>
                  </div>

                  {(userBalance <= 0 || !isWalletSufficient) && (
                    <div className="pt-2">
                      <p className="text-[11px] font-bold text-rose-300 mb-2">
                        Insufficient balance - Fund Wallet (Need ₦{Math.max(0, cartTotal - userBalance).toLocaleString()} more)
                      </p>
                      <button
                        type="button"
                        onClick={() => navigateTo('fund_wallet')}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-black text-xs hover:brightness-110 cursor-pointer"
                      >
                        ⚡ Fund Wallet Now
                      </button>
                    </div>
                  )}
                </div>

                {/* Pay with Wallet Button */}
                <button
                  onClick={handleConfirmOrder}
                  disabled={isCheckingOut || userBalance <= 0 || !isWalletSufficient}
                  className={`w-full py-3 rounded-2xl font-black text-xs transition active:scale-95 flex items-center justify-center gap-2 shadow-xl ${
                    userBalance <= 0 || !isWalletSufficient
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white shadow-orange-950/50 hover:brightness-110 cursor-pointer'
                  }`}
                >
                  {isCheckingOut ? (
                    <span>Processing Wallet Payment...</span>
                  ) : userBalance <= 0 || !isWalletSufficient ? (
                    <span>Insufficient Balance - Fund Wallet</span>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Pay with Wallet (₦{cartTotal.toLocaleString()})</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* VIEW 3: MY ORDERS & SECRET KEY VAULT */}
        {marketView === 'orders' && (
          <div className="p-3 space-y-3">
            <div className="p-3 rounded-2xl bg-[#23143f] border border-purple-800/50 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black text-white flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#ff6b00]" />
                  <span>
                    {ordersRoleTab === 'buyer'
                      ? `My Orders & Escrow Keys (${myOrders.length})`
                      : ordersRoleTab === 'seller'
                      ? `My Sales (as Seller) (${mySales.length})`
                      : `My Invoices (${buyerInvoices.length})`}
                  </span>
                </h3>
                <p className="text-[10px] text-purple-300 mt-0.5">
                  {ordersRoleTab === 'buyer'
                    ? 'Only your personal Escrow orders & release keys'
                    : ordersRoleTab === 'seller'
                    ? 'Orders placed at your shop (ask buyer for Secret Key)'
                    : 'Proforma & shop invoices you created on Naznet Market'}
                </p>
              </div>

              <button
                onClick={() => navigateTo(isMerchantUser ? 'merchant_dashboard' : 'merchant_register')}
                className="px-2.5 py-1 rounded-xl bg-purple-900/60 border border-purple-600/50 text-[10px] font-black text-amber-300 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <Store className="w-3 h-3" />
                <span>{isMerchantUser ? 'My Shop' : 'Become a Vendor'}</span>
              </button>
            </div>

            {!isLoggedInUser ? (
              <div className="p-8 text-center bg-[#23143f]/80 rounded-3xl border border-purple-800/60 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center mx-auto text-amber-300">
                  <Lock className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-black text-white">Login to see your Escrow Orders</h4>
                <p className="text-[11px] text-purple-300 max-w-xs mx-auto">
                  For your privacy and Escrow protection, orders and Secret Keys are strictly tied to your signed-in account.
                </p>
                <button
                  type="button"
                  onClick={() => navigateTo('auth')}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white text-xs font-black shadow-md cursor-pointer"
                >
                  Login to Account
                </button>
              </div>
            ) : (
              <>
                {/* Split Buyer vs Seller vs Invoices Role Tabs */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#130826] border border-purple-800/60">
                  <button
                    type="button"
                    onClick={() => setOrdersRoleTab('buyer')}
                    className={`py-2 px-1.5 rounded-xl text-[10px] font-black transition flex items-center justify-center gap-1 cursor-pointer ${
                      ordersRoleTab === 'buyer'
                        ? 'bg-[#ff6b00] text-white shadow-sm'
                        : 'text-purple-300 hover:text-white'
                    }`}
                  >
                    <span>Orders</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-black/30">
                      {myOrders.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrdersRoleTab('seller')}
                    className={`py-2 px-1.5 rounded-xl text-[10px] font-black transition flex items-center justify-center gap-1 cursor-pointer ${
                      ordersRoleTab === 'seller'
                        ? 'bg-purple-700 text-white shadow-sm'
                        : 'text-purple-300 hover:text-white'
                    }`}
                  >
                    <span>Sales</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-black/30">
                      {mySales.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrdersRoleTab('invoices')}
                    className={`py-2 px-1.5 rounded-xl text-[10px] font-black transition flex items-center justify-center gap-1 cursor-pointer ${
                      ordersRoleTab === 'invoices'
                        ? 'bg-[#AF2EBF] text-white shadow-sm'
                        : 'text-purple-300 hover:text-white'
                    }`}
                  >
                    <FileText className="w-3 h-3" />
                    <span>Invoices</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-black/30">
                      {buyerInvoices.length}
                    </span>
                  </button>
                </div>

                {ordersRoleTab === 'invoices' ? (
                  buyerInvoices.length === 0 ? (
                    <div className="p-8 text-center bg-[#23143f]/60 rounded-3xl border border-purple-900/40 space-y-2">
                      <FileText className="w-10 h-10 text-purple-400/50 mx-auto" />
                      <h4 className="text-xs font-bold text-white">No Invoices Yet</h4>
                      <p className="text-[10px] text-purple-300">
                        Open any shop page and tap &quot;Create Invoice&quot; to generate a proforma or customer invoice.
                      </p>
                      <button
                        type="button"
                        onClick={() => setMarketView('shop')}
                        className="mt-2 px-4 py-1.5 rounded-xl bg-[#AF2EBF] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Browse Shops
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {buyerInvoices.map((inv) => {
                        const isCancelled =
                          isCancelledOrderStatus(inv.status, inv.escrow_status) ||
                          buyerOrders.some((o) => {
                            const targetU = String(inv.invoice_number || '').trim().toUpperCase();
                            const stripped = targetU.replace(/^INV-/i, '');
                            const oidU = String(o.id || '').trim().toUpperCase();
                            const dbId = String(o.dbOrderId || '').trim();
                            const matched =
                              dbId === String(inv.id) ||
                              oidU === targetU ||
                              oidU === stripped ||
                              `INV-${oidU}` === targetU;
                            return matched && (o.status === 'Cancelled' || o.escrowStatus === 'cancelled');
                          });
                        const isCompleted =
                          !isCancelled &&
                          (inv.escrow_claimed === true ||
                            inv.escrow_status === 'released' ||
                            inv.status === 'completed' ||
                            inv.status === 'paid');
                        const isDraft = !isCancelled && inv.status === 'draft';
                        const isPendingEscrow =
                          !isCancelled &&
                          !isCompleted &&
                          !isDraft &&
                          (inv.status === 'pending_escrow' ||
                            (inv.escrow_status === 'pending' && Boolean(inv.escrow_code)));
                        const isOldUnpaid = !isCancelled && !isCompleted && !isDraft && !isPendingEscrow;
                        return (
                          <div
                            key={inv.id}
                            className={`p-3 bg-[#23143f] rounded-2xl border space-y-2 ${
                              isCancelled ? 'border-rose-500/50' : 'border-purple-800/40'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs pb-1.5 border-b border-purple-900/40">
                              <div>
                                <span className="font-mono font-black text-white">{inv.invoice_number}</span>
                                <span className="text-[10px] text-purple-300 block">
                                  {inv.shop_name || 'Naznet Market Shop'} •{' '}
                                  {new Date(inv.created_at).toLocaleDateString('en-NG')}
                                </span>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                  isCancelled
                                    ? 'bg-rose-600 text-white border-rose-500'
                                    : isCompleted
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                    : isDraft
                                    ? 'bg-slate-700/60 text-slate-300 border-slate-600'
                                    : isPendingEscrow
                                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                }`}
                              >
                                {isCancelled
                                  ? 'CANCELLED - REFUNDED'
                                  : isCompleted
                                  ? 'COMPLETED ✓'
                                  : isDraft
                                  ? 'DRAFT'
                                  : isPendingEscrow
                                  ? 'PENDING ESCROW'
                                  : 'UNPAID'}
                              </span>
                            </div>

                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-purple-200">
                                {inv.items.length} item{inv.items.length === 1 ? '' : 's'} •{' '}
                                {(() => {
                                  const invOpt = normalizeDeliveryOption(
                                    inv.deliveryOption ?? inv.delivery_type,
                                    inv.delivery_fee
                                  );
                                  if (invOpt === 'pickup') return 'Pickup Yourself (FREE)';
                                  if (invOpt === 'shop_rider') return "Contact Shop's Riders (₦0)";
                                  return `Naznet Delivery (₦${inv.delivery_fee.toLocaleString('en-NG')})`;
                                })()}
                              </span>
                              <span
                                className={`font-black ${
                                  isCancelled ? 'text-rose-300 line-through' : 'text-[#FFD700]'
                                }`}
                              >
                                ₦{inv.grand_total.toLocaleString('en-NG')}
                              </span>
                            </div>

                            {!isCancelled &&
                              normalizeDeliveryOption(inv.deliveryOption ?? inv.delivery_type, inv.delivery_fee) === 'pickup' && (
                                <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-200">
                                  {PICKUP_RECEIPT_NOTICE}
                                </div>
                              )}

                            {!isCancelled &&
                              normalizeDeliveryOption(inv.deliveryOption ?? inv.delivery_type, inv.delivery_fee) === 'shop_rider' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveShopRidersTarget({
                                      shopId: String(inv.shop_id || ''),
                                      shopName: inv.shop_name || 'Shop',
                                      shopPhone: inv.shop_phone || '',
                                      shopLocation: inv.shop_location || '',
                                      invoiceNumber: inv.invoice_number,
                                      escrowCode: inv.escrow_code || null,
                                      returnScreen: 'market',
                                    });
                                    navigateTo('shop_riders');
                                  }}
                                  className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#AF2EBF] hover:brightness-110 text-white text-[10.5px] font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                                >
                                  <Truck className="w-3.5 h-3.5" />
                                  <span>Contact Shop&apos;s Riders</span>
                                </button>
                              )}

                            {isCancelled ? (
                              <div className="p-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-[10.5px] font-bold text-rose-200">
                                This escrow code is no longer valid - Order was cancelled. Amount Refunded: ₦{inv.grand_total.toLocaleString('en-NG')} to Buyer Wallet.
                              </div>
                            ) : isPendingEscrow && inv.escrow_code ? (
                              <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-2 text-[10.5px]">
                                <span className="text-amber-200 font-bold">
                                  Your 6-Digit Escrow Code:
                                </span>
                                <span className="font-mono font-black text-sm tracking-widest text-[#FFD700]">
                                  {inv.escrow_code}
                                </span>
                              </div>
                            ) : null}

                            {isOldUnpaid && inv.balance_due > 0 && (
                              <div className="text-[10px] font-bold text-rose-300">
                                Balance Due: ₦{inv.balance_due.toLocaleString('en-NG')}
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                              <button
                                type="button"
                                onClick={async () => {
                                  setPayUnpaidBuyerInvoice(null);
                                  const freshInv =
                                    (await fetchInvoiceByIdOrNumberFromSupabase({
                                      invoiceId: inv.id,
                                      invoiceNumber: inv.invoice_number,
                                    })) || inv;
                                  setBuyerInvoices((prev) =>
                                    prev.map((row) =>
                                      row.id === freshInv.id ? { ...row, ...freshInv } : row
                                    )
                                  );
                                  setSelectedBuyerInvoice(freshInv);
                                }}
                                className="flex-1 py-1.5 px-2.5 rounded-xl bg-purple-900/70 hover:bg-purple-800 border border-purple-600/50 text-white text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                                <span>View / Print</span>
                              </button>
                              {isOldUnpaid && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedBuyerInvoice(null);
                                    setPayUnpaidBuyerInvoice(inv);
                                  }}
                                  className="py-1.5 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[10px] font-black flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Wallet className="w-3 h-3" />
                                  <span>Pay with Wallet</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={async () => {
                                  await downloadInvoiceReceiptImage(inv);
                                }}
                                className="py-1.5 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                <span>Receipt</span>
                              </button>
                              <a
                                href={buildInvoiceWhatsAppUrl(inv, undefined, false)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="py-1.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center gap-1"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>Share</span>
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <>
                {/* Status Filter Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[11px]">
                  {(['All', 'Pending', 'Shipped', 'Delivered', 'Cancelled'] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setOrderFilterTab(tab)}
                      className={`px-3 py-1 rounded-xl font-bold whitespace-nowrap transition cursor-pointer ${
                        orderFilterTab === tab
                          ? 'bg-[#ff6b00] text-white shadow-xs'
                          : 'bg-purple-950/60 text-purple-400 hover:text-white'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>

                {isLoadingOrders && displayedMyOrders.length === 0 ? (
                  <div className="p-8 text-center bg-[#23143f]/60 rounded-3xl border border-purple-900/40 space-y-2">
                    <Clock className="w-8 h-8 text-amber-400 animate-spin mx-auto" />
                    <p className="text-xs font-bold text-purple-200">Loading your Escrow orders...</p>
                  </div>
                ) : displayedMyOrders.length === 0 ? (
                  <div className="p-8 text-center bg-[#23143f]/60 rounded-3xl border border-purple-900/40 space-y-2">
                    <Package className="w-10 h-10 text-purple-400/50 mx-auto" />
                    <h4 className="text-xs font-bold text-white">
                      {ordersRoleTab === 'buyer' ? 'No Buyer Orders Found' : 'No Seller Sales Found'}
                    </h4>
                    <p className="text-[10px] text-purple-300">
                      {ordersRoleTab === 'buyer'
                        ? "You haven't placed any Naznet Market orders with this account yet."
                        : 'No customers have placed Escrow orders with your shop yet.'}
                    </p>
                    {ordersRoleTab === 'buyer' && (
                      <button
                        onClick={() => setMarketView('shop')}
                        className="mt-2 px-4 py-1.5 rounded-xl bg-[#ff6b00] text-white text-[11px] font-bold cursor-pointer"
                      >
                        Start Shopping
                      </button>
                    )}
                  </div>
                ) : (
                  displayedMyOrders.map((order) => {
                    const orderNormDeliveryOpt = normalizeDeliveryOption(
                      order.deliveryOption,
                      order.deliveryFee
                    );
                    const isDeliveryOrder =
                      order.deliveryOption === 'delivery' ||
                      orderNormDeliveryOpt === 'naznet_delivery';
                    const isShopRiderOrder = orderNormDeliveryOpt === 'shop_rider';
                    const isPickupOrder = orderNormDeliveryOpt === 'pickup';
                    const transport = order.transport || null;
                    const deliveryStage =
                      transport?.delivery_status ||
                      order.deliveryStatus ||
                      (order.fundsReleased ? 'completed' : 'paid_escrow');
                    const isDisputed = order.escrowStatus === 'disputed' || deliveryStage === 'disputed';
                    const isCompleted =
                      !isDisputed &&
                      (order.escrowStatus === 'completed' ||
                        order.fundsReleased ||
                        deliveryStage === 'completed');
                    const isPending = !isCompleted && !isDisputed && order.status !== 'Cancelled';
                    const isBuyerOwner = isOrderBuyer(order, activeAuthUserId);
                    const isSellerOwner = isOrderSeller(order, activeAuthUserId, user?.merchantId);
                    const canViewKey =
                      order.status !== 'Cancelled' &&
                      order.escrowStatus !== 'cancelled' &&
                      ordersRoleTab === 'buyer' &&
                      isBuyerOwner &&
                      Boolean(order.secretKey);
                    const canTrackOrder = isBuyerOwner || isSellerOwner;
                    const safeOrderTotal = safeAmount(
                      order.totalAmount ?? order.total,
                      0
                    );
                    const safeDeliveryFee = safeAmount(
                      transport?.delivery_fee ?? order.deliveryFee,
                      0
                    );
                    const safeBuyerFee = resolveRecordBuyerFee(order);
                    const safeProductSub = Math.max(0, safeOrderTotal - safeDeliveryFee - safeBuyerFee);
                    const autoConfirmText =
                      isDeliveryOrder && deliveryStage === 'delivered' && !isCompleted && !isDisputed
                        ? formatAutoConfirmCountdown(transport?.delivered_at)
                        : null;
                    const rowIdKey = order.dbOrderId || order.id;

                    return (
                      <div
                        key={rowIdKey}
                        className="p-3 bg-[#23143f] rounded-2xl border border-purple-800/40 space-y-2.5"
                      >
                        {/* Top Bar */}
                        <div className="flex items-center justify-between text-xs pb-1.5 border-b border-purple-900/40 gap-2">
                          <div>
                            <span className="font-mono font-bold text-white">#{order.id}</span>
                            <span className="text-[10px] text-purple-400 block">{order.date}</span>
                          </div>

                          {/* Live Delivery Stage OR Escrow Status Badge */}
                          {order.status === 'Cancelled' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              Cancelled &amp; Refunded
                            </span>
                          ) : isDeliveryOrder ? (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border ${getDeliveryStageBadgeClass(
                                deliveryStage
                              )}`}
                            >
                              {getDeliveryStageLabel(deliveryStage)}
                            </span>
                          ) : isPending ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Escrow Locked
                            </span>
                          ) : isCompleted ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              Delivered &amp; Released
                            </span>
                          ) : isDisputed ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-400 border border-rose-500/30">
                              Disputed / Protected
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400">
                              {order.status}
                            </span>
                          )}
                        </div>

                        {/* Merchant & Delivery method */}
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-purple-300 flex items-center gap-1">
                            <Store className="w-3 h-3 text-amber-400" />
                            <strong className="text-white">{order.merchantShopName || 'Naznet Store'}</strong>
                          </span>
                          <span className="text-amber-300 text-[10px] font-bold">
                            {isDeliveryOrder
                              ? `🚚 ${transport?.route_label || `Naznet Delivery (₦${safeDeliveryFee.toLocaleString('en-NG')})`}`
                              : isShopRiderOrder
                              ? "🏍️ Contact Shop's Riders (₦0)"
                              : '📍 Pickup Yourself (FREE)'}
                          </span>
                        </div>

                        {order.status !== 'Cancelled' && isPickupOrder && (
                          <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-200">
                            {PICKUP_RECEIPT_NOTICE}
                          </div>
                        )}

                        {order.status !== 'Cancelled' && isShopRiderOrder && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveShopRidersTarget({
                                shopId: String(order.shopId || order.merchantId || ''),
                                shopName: order.merchantShopName || 'Shop',
                                shopPhone: order.merchantPhone || '',
                                shopLocation: order.merchantLocation || '',
                                invoiceNumber: order.id,
                                escrowCode: canViewKey ? order.secretKey || null : null,
                                returnScreen: 'market',
                              });
                              navigateTo('shop_riders');
                            }}
                            className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#AF2EBF] hover:brightness-110 text-white text-[10.5px] font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Contact Shop&apos;s Riders</span>
                          </button>
                        )}

                        {/* Items mini list (Strictly NNaN-safe) */}
                        <div className="space-y-1">
                          {(order.items && order.items.length > 0
                            ? order.items
                            : [
                                {
                                  productId: order.id,
                                  name: order.merchantShopName || 'Market Item',
                                  quantity: safeQuantity(order.quantity, 1),
                                  price: safeProductSub || safeOrderTotal,
                                  image: '',
                                },
                              ]
                          ).map((it, idx) => {
                            const qty = safeQuantity((it as any)?.quantity ?? (it as any)?.qty ?? order.quantity, 1);
                            const unit = safeAmount((it as any)?.price ?? (it as any)?.unit_price ?? order.unitPrice, 0);
                            const rawLineAmt = safeAmount((it as any)?.amount ?? (it as any)?.total, 0);
                            const lineTotal =
                              unit > 0 ? unit * qty : rawLineAmt > 0 ? rawLineAmt : safeProductSub;

                            return (
                              <div key={idx} className="flex items-center justify-between text-xs text-purple-200 gap-2">
                                <span className="truncate max-w-[190px]">{it.name || 'Market Item'}</span>
                                <span className="font-bold text-white shrink-0">
                                  x {qty} • ₦{lineTotal.toLocaleString('en-NG')}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        {/* Delivery Address + Rider Info + Fee Split Card (for Delivery Orders) */}
                        {isDeliveryOrder && (
                          <div className="p-2.5 rounded-xl bg-[#180b2d] border border-purple-800/60 space-y-1.5 text-[10.5px]">
                            <div className="flex items-start gap-1.5 text-purple-200">
                              <MapPin className="w-3.5 h-3.5 text-[#ff6b00] shrink-0 mt-0.5" />
                              <span className="leading-snug">
                                <strong className="text-white">Deliver to:</strong>{' '}
                                {transport?.address?.fullFormatted || order.address.fullAddress}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] pt-1 border-t border-purple-900/50">
                              <span className="text-purple-300">
                                Product: <strong className="text-white">₦{safeProductSub.toLocaleString('en-NG')}</strong>
                              </span>
                              <span className="text-amber-300 font-bold">
                                Delivery Fee: ₦{safeDeliveryFee.toLocaleString('en-NG')}
                              </span>
                              {safeBuyerFee > 0 && (
                                <span className="text-purple-200 font-bold">
                                  Buyer Fee: ₦{safeBuyerFee.toLocaleString('en-NG')}
                                </span>
                              )}
                            </div>

                            {transport?.rider && (
                              <div className="p-2 rounded-lg bg-sky-950/50 border border-sky-500/40 flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <span className="text-[10px] font-black text-sky-300 block">
                                    🏍️ Rider: {transport.rider.name}
                                  </span>
                                  <span className="text-[9.5px] text-purple-200 font-mono">
                                    {transport.rider.phone} • Code: {transport.rider.trackingCode}
                                  </span>
                                </div>
                                <a
                                  href={`tel:${transport.rider.phone}`}
                                  className="px-2 py-1 rounded-lg bg-sky-600 text-white text-[9.5px] font-bold flex items-center gap-1 shrink-0"
                                >
                                  <Phone className="w-2.5 h-2.5" />
                                  <span>Call</span>
                                </a>
                              </div>
                            )}

                            {autoConfirmText && (
                              <div className="px-2 py-1 rounded-lg bg-teal-950/60 border border-teal-500/40 text-teal-200 text-[10px] font-bold flex items-center gap-1.5">
                                <Clock className="w-3 h-3 text-teal-300 shrink-0" />
                                <span>{autoConfirmText}</span>
                              </div>
                            )}

                            {isDisputed && (
                              <div className="px-2 py-1 rounded-lg bg-rose-950/70 border border-rose-500/40 text-rose-200 text-[10px] font-bold">
                                ⚠️ Problem Reported (Kaya bai yi ba) — Escrow FROZEN
                                {order.disputeReason ? `: "${order.disputeReason}"` : ''}
                              </div>
                            )}
                          </div>
                        )}

                        {!isDeliveryOrder && safeBuyerFee > 0 && (
                          <div className="px-2.5 py-1.5 rounded-xl bg-[#180b2d] border border-purple-800/60 flex items-center justify-between text-[10px]">
                            <span className="text-purple-300">
                              Product: <strong className="text-white">₦{safeProductSub.toLocaleString('en-NG')}</strong>
                            </span>
                            <span className="text-amber-300 font-bold">
                              Buyer Fee: ₦{safeBuyerFee.toLocaleString('en-NG')}
                            </span>
                          </div>
                        )}

                        {/* Secret Key Section - Buyer gets View Secret Key, Seller sees 2% Commission Breakdown */}
                        {ordersRoleTab === 'buyer' ? (
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-purple-950/80 border border-purple-800/60 text-[10px]">
                            <span className="text-purple-300 flex items-center gap-1 font-medium">
                              <KeyRound className="w-3 h-3 text-amber-400" />
                              <span>Escrow Secret Key:</span>
                            </span>
                            <span className="font-mono font-bold tracking-widest text-amber-300">
                              ••••••
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {(() => {
                              const grossSale = Math.max(0, safeProductSub || safeOrderTotal);
                              const naznetComm =
                                safeAmount((order as any).sellerFee ?? (order as any).seller_fee, 0) ||
                                Math.round(grossSale * 0.02);
                              const sellerNet = Math.max(0, grossSale - naznetComm);
                              return (
                                <div className="px-2.5 py-2 rounded-xl bg-emerald-950/40 border border-emerald-500/30 space-y-1 text-[10px]">
                                  <div className="flex items-center justify-between text-purple-200">
                                    <span>Order Sale Price:</span>
                                    <span className="font-bold text-white">₦{grossSale.toLocaleString('en-NG')}</span>
                                  </div>
                                  <div className="flex items-center justify-between text-amber-300">
                                    <span>Naznet Commission (2%):</span>
                                    <span className="font-bold">-₦{naznetComm.toLocaleString('en-NG')}</span>
                                  </div>
                                  <div className="flex items-center justify-between pt-1 border-t border-emerald-500/20 text-emerald-300 font-black">
                                    <span>Your Net Payout (98%):</span>
                                    <span>₦{sellerNet.toLocaleString('en-NG')}</span>
                                  </div>
                                </div>
                              );
                            })()}
                            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-purple-950/80 border border-amber-500/30 text-[10px]">
                              <span className="text-amber-300 flex items-center gap-1 font-bold">
                                <KeyRound className="w-3 h-3 text-amber-400" />
                                <span>Manage in My Shop Dashboard</span>
                              </span>
                              <span className="text-purple-300 font-semibold">
                                Buyer: {order.customerName}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Buyer Delivery Action Bar: [I Received My Order - Confirm] & [Problem - Kaya bai yi ba] */}
                        {ordersRoleTab === 'buyer' && isBuyerOwner && isDeliveryOrder && isPending && (
                          <div className="grid grid-cols-2 gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={confirmingDeliveryOrderId === rowIdKey}
                              onClick={() => handleBuyerConfirmReceived(order)}
                              className="py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-[10.5px] font-black flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                {confirmingDeliveryOrderId === rowIdKey
                                  ? 'Releasing...'
                                  : 'I Received My Order'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDisputeOrder(order);
                                setDisputeReasonText('');
                              }}
                              className="py-2 px-2 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-700/70 text-rose-200 text-[10.5px] font-black flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer"
                            >
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">Problem - Kaya bai yi ba</span>
                            </button>
                          </div>
                        )}

                        {/* Price & Action Buttons */}
                        <div className="flex items-center justify-between pt-2 border-t border-purple-900/40 gap-2">
                          <div>
                            <span className="text-[10px] text-purple-400 block">Total Escrow:</span>
                            <span className="font-black text-amber-300 text-xs">
                              ₦{safeOrderTotal.toLocaleString('en-NG')}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap justify-end">
                            {/* Secret Key Button - ONLY BUYER (currentUser.id == order.buyer_id) CAN VIEW */}
                            {canViewKey && (
                              <button
                                onClick={() => {
                                  setSecretKeyPinOrder(order);
                                  setEnteredPin('');
                                  setPinError(null);
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-[10.5px] font-black flex items-center gap-1 transition active:scale-95 cursor-pointer"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>Secret Key</span>
                              </button>
                            )}

                            {ordersRoleTab === 'seller' && isPending && (
                              <button
                                onClick={() => navigateTo('merchant_dashboard')}
                                className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[10.5px] font-black flex items-center gap-1 transition active:scale-95 cursor-pointer"
                              >
                                <Store className="w-3 h-3" />
                                <span>Manage in Shop</span>
                              </button>
                            )}

                            {/* Track Button - ONLY buyer/seller of this order */}
                            {canTrackOrder && (
                              <button
                                onClick={() => setTrackingOrder(order)}
                                className="px-2.5 py-1.5 rounded-xl bg-purple-950 hover:bg-purple-900 border border-purple-700/60 text-purple-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Truck className="w-3 h-3" />
                                <span>Track Live</span>
                              </button>
                            )}

                            {/* Cancel Order Button (Buyer can cancel while Pending Escrow & before Rider Pickup -> refunds wallet & releases reserved stock) */}
                            {ordersRoleTab === 'buyer' &&
                              isBuyerOwner &&
                              isPending &&
                              deliveryStage !== 'rider_picked_up' &&
                              deliveryStage !== 'on_the_way' &&
                              deliveryStage !== 'delivered' && (
                                <button
                                  type="button"
                                  onClick={() => setCancelOrderTarget(order)}
                                  className="px-2.5 py-1.5 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-700/70 text-rose-200 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition"
                                  title="Cancel order, refund wallet & release reserved stock"
                                >
                                  <X className="w-3 h-3" />
                                  <span>Cancel</span>
                                </button>
                              )}

                            {/* Dispute Button for Pickup Orders while pending */}
                            {ordersRoleTab === 'buyer' && isBuyerOwner && !isDeliveryOrder && isPending && (
                              <button
                                onClick={() => {
                                  setDisputeOrder(order);
                                  setDisputeReasonText('');
                                }}
                                className="p-1.5 rounded-xl bg-rose-950/50 hover:bg-rose-900 border border-rose-800/60 text-rose-300 cursor-pointer"
                                title="Report Issue / Dispute"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* VIEW 4: WISHLIST PAGE */}
        {marketView === 'wishlist' && (
          <div className="p-3 space-y-3">
            <div className="p-3 rounded-2xl bg-[#23143f] border border-purple-800/50 flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black text-white flex items-center gap-1.5">
                  <Heart className="w-4 h-4 text-rose-400 fill-rose-500" />
                  <span>My Wishlist ({wishlistCount})</span>
                </h3>
                <p className="text-[10px] text-purple-300 mt-0.5">Your saved marketplace items</p>
              </div>
            </div>

            {wishlist.length === 0 ? (
              <div className="p-8 text-center bg-[#23143f]/60 rounded-3xl border border-purple-900/40 space-y-2">
                <Heart className="w-10 h-10 text-rose-400/50 mx-auto" />
                <h4 className="text-xs font-bold text-white">Your Wishlist is Empty</h4>
                <p className="text-[10px] text-purple-300">Tap the heart icon on any product to save it here.</p>
                <button
                  onClick={() => setMarketView('shop')}
                  className="mt-2 px-4 py-1.5 rounded-xl bg-[#ff6b00] text-white text-[11px] font-bold"
                >
                  Explore Products
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {inventory
                  .filter((p) => wishlist.some((id) => String(id) === String(p.id)))
                  .map((prod) => (
                    <div
                      key={prod.id}
                      onClick={() => handleOpenDetail(prod)}
                      className="bg-[#23143f] rounded-2xl border border-purple-800/50 overflow-hidden flex flex-col justify-between hover:border-[#ff6b00]/60 transition shadow-sm cursor-pointer group"
                    >
                      <div className="relative w-full h-[150px] bg-purple-950/60 overflow-hidden shrink-0">
                        <img
                          src={getThumbnailImageUrl(prod.images[0], { width: 300, quality: 60 })}
                          alt={prod.name}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          onError={(e) =>
                            handleOptimizedImageError(
                              e.currentTarget,
                              prod.images[0],
                              getCategoryPlaceholderImage(prod.category)
                            )
                          }
                        />
                        <div className="absolute top-1.5 right-1.5">
                          <button
                            onClick={(e) => handleToggleWishlist(prod.id, e)}
                            className="w-6 h-6 rounded-full bg-black/60 backdrop-blur-xs text-rose-400 hover:text-white flex items-center justify-center shrink-0"
                            title="Remove from wishlist"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ring-2 ring-black/70 shadow-xs shrink-0 ${
                              prod.stock <= 0
                                ? 'bg-rose-500'
                                : prod.stock <= settings.lowStockLimit
                                ? 'bg-amber-400'
                                : 'bg-emerald-400'
                            }`}
                          />
                          <span className="text-[8px] bg-black/75 backdrop-blur-xs text-purple-200 px-1.5 py-0.5 rounded font-semibold truncate max-w-[90px]">
                            {prod.category}
                          </span>
                        </div>
                      </div>

                      <div className="p-2 flex-1 flex flex-col justify-between space-y-1">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1 text-[9px] text-purple-300 font-medium truncate">
                            <Store className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                            <span className="truncate">{prod.merchantShopName}</span>
                          </div>
                          <h4 className="text-xs font-bold text-white truncate" title={prod.name}>
                            {prod.name}
                          </h4>
                          <span className="text-[13px] font-black text-amber-300 block pt-0.5">
                            ₦{prod.finalPrice.toLocaleString()}
                          </span>
                        </div>
                        {isOwnProduct(prod) ? (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              showToast(SELF_PURCHASE_TOAST_MESSAGE);
                            }}
                            className="w-full"
                          >
                            <button
                              type="button"
                              disabled
                              className="w-full h-7 py-1 px-2 rounded-xl text-[10px] font-bold flex items-center justify-center gap-1 bg-slate-700/80 text-slate-300 border border-slate-600/60 cursor-not-allowed pointer-events-none"
                            >
                              <Lock className="w-3 h-3 shrink-0" />
                              <span className="truncate">This is Your Shop</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddToCart(prod, 1, e);
                            }}
                            disabled={prod.stock <= 0}
                            className={`w-full h-7 py-1 px-2 rounded-xl text-[11px] font-bold transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer ${
                              prod.stock <= 0
                                ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                : 'bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white shadow-xs hover:brightness-110'
                            }`}
                          >
                            <ShoppingCart className="w-3 h-3" />
                            <span>Move to Cart</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* ================= PRODUCT DETAIL FULL MODAL ================= */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-[#170a2a] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Header */}
            <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/50 flex items-center justify-between">
              <span className="text-[10px] font-black text-[#ff6b00] uppercase tracking-wider flex items-center gap-1">
                <Store className="w-3 h-3" />
                <span>{selectedProduct.merchantShopName || selectedProduct.category}</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => handleToggleWishlist(selectedProduct.id, e)}
                  className={`w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center transition cursor-pointer ${
                    wishlist.some((id) => String(id) === String(selectedProduct.id))
                      ? 'text-rose-500'
                      : 'text-purple-300 hover:text-white'
                  }`}
                  title="Save to Wishlist"
                >
                  <Heart className={`w-4 h-4 ${wishlist.some((id) => String(id) === String(selectedProduct.id)) ? 'fill-rose-500 text-rose-500' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedProduct(null)}
                  className="w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center text-purple-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 overflow-y-auto space-y-3.5 scrollbar-none">
              {/* Main Image & Swipeable Gallery (1/5 counter, arrows, dots, thumbnails, tap to zoom) */}
              {(() => {
                const imgs =
                  selectedProduct.images && selectedProduct.images.length > 0
                    ? selectedProduct.images
                    : [getCategoryPlaceholderImage(selectedProduct.category)];
                const safeIdx = Math.min(activeImageIdx, imgs.length - 1);
                return (
                  <div className="space-y-2">
                    <div
                      className="relative w-full h-56 bg-purple-950 rounded-2xl overflow-hidden border border-purple-800/60 select-none"
                      onTouchStart={(e) => {
                        touchStartXRef.current = e.touches[0].clientX;
                      }}
                      onTouchEnd={(e) => {
                        if (touchStartXRef.current === null || imgs.length <= 1) return;
                        const diff = e.changedTouches[0].clientX - touchStartXRef.current;
                        touchStartXRef.current = null;
                        if (Math.abs(diff) > 35) {
                          if (diff < 0) {
                            setActiveImageIdx((idx) => (idx + 1) % imgs.length);
                          } else {
                            setActiveImageIdx((idx) => (idx - 1 + imgs.length) % imgs.length);
                          }
                        }
                      }}
                    >
                      <img
                        src={getDetailImageUrl(imgs[safeIdx])}
                        alt={selectedProduct.name}
                        decoding="async"
                        onError={(e) =>
                          handleOptimizedImageError(
                            e.currentTarget,
                            imgs[safeIdx],
                            getCategoryPlaceholderImage(selectedProduct.category)
                          )
                        }
                        onClick={() => {
                          setZoomScale(1);
                          setZoomViewer({
                            urls: imgs,
                            idx: safeIdx,
                            title: selectedProduct.name,
                          });
                        }}
                        className="w-full h-full object-cover cursor-zoom-in"
                      />
                      {selectedProduct.discount > 0 && (
                        <div className="absolute top-2 left-2">
                          <span className="text-xs font-black bg-[#ff6b00] text-white px-2 py-0.5 rounded-md shadow-xs">
                            -{selectedProduct.discount}% OFF
                          </span>
                        </div>
                      )}
                      <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/75 text-white text-[10px] font-bold flex items-center gap-1">
                        <ZoomIn className="w-3 h-3" />
                        <span>
                          {safeIdx + 1}/{imgs.length}
                        </span>
                      </span>
                      {imgs.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveImageIdx((idx) => (idx - 1 + imgs.length) % imgs.length);
                            }}
                            className="absolute left-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                            aria-label="Previous image"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveImageIdx((idx) => (idx + 1) % imgs.length);
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                            aria-label="Next image"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>

                    {imgs.length > 1 && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 overflow-x-auto pb-1">
                          {imgs.map((img, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveImageIdx(idx)}
                              className={`w-12 h-12 rounded-xl overflow-hidden border-2 transition shrink-0 cursor-pointer ${
                                safeIdx === idx ? 'border-[#ff6b00]' : 'border-transparent opacity-60'
                              }`}
                            >
                              <img
                                src={getThumbnailImageUrl(img, { width: 300, quality: 60 })}
                                alt="Thumb"
                                loading="lazy"
                                decoding="async"
                                onError={(e) => handleOptimizedImageError(e.currentTarget, img)}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {imgs.map((_, idx) => (
                            <span
                              key={idx}
                              className={`h-1.5 rounded-full transition-all ${
                                safeIdx === idx ? 'w-3.5 bg-[#ff6b00]' : 'w-1.5 bg-purple-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Title, Smart Metadata Badges & Price Breakdown */}
              {(() => {
                const isService =
                  Boolean(selectedProduct.isService) || isServiceCategory(selectedProduct.category);
                const isUnlimited = Boolean(selectedProduct.unlimitedStock) || isService;
                const isOutOfStock = !isUnlimited && selectedProduct.stock <= 0;
                const isLowStock = !isUnlimited && selectedProduct.stock > 0 && selectedProduct.stock <= 10;
                return (
                  <>
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold text-amber-300 uppercase">
                        {selectedProduct.category}
                        {selectedProduct.subCategory ? ` › ${selectedProduct.subCategory}` : ''}
                      </span>
                      <h3 className="text-sm font-black text-white leading-tight">{selectedProduct.name}</h3>

                      <div className="flex items-center flex-wrap gap-2 pt-0.5">
                        <div className="flex items-center text-amber-400 text-xs">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 mr-1" />
                          <span className="font-bold">{selectedProduct.rating.toFixed(1)}</span>
                        </div>
                        <span className="text-purple-400 text-xs">• {selectedProduct.sold} sold</span>
                        <span
                          className={`text-xs font-bold ${
                            isOutOfStock
                              ? 'text-rose-400'
                              : isLowStock
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          •{' '}
                          {isService
                            ? 'Service Listing'
                            : isUnlimited
                            ? 'Unlimited Stock'
                            : isOutOfStock
                            ? 'Out of Stock'
                            : isLowStock
                            ? `Low Stock (${selectedProduct.stock} left)`
                            : `In Stock (${selectedProduct.stock})`}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {selectedProduct.condition && !isService && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-900/70 border border-purple-700/60 text-purple-100 text-[10px] font-bold">
                            {selectedProduct.condition}
                          </span>
                        )}
                        {selectedProduct.brand && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-900/70 border border-purple-700/60 text-purple-100 text-[10px] font-bold">
                            Brand: {selectedProduct.brand}
                          </span>
                        )}
                        {selectedProduct.size && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-900/70 border border-purple-700/60 text-purple-100 text-[10px] font-bold">
                            Size: {selectedProduct.size}
                          </span>
                        )}
                        {selectedProduct.color && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-900/70 border border-purple-700/60 text-purple-100 text-[10px] font-bold">
                            Color: {selectedProduct.color}
                          </span>
                        )}
                        {selectedProduct.negotiable && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold">
                            Price Negotiable
                          </span>
                        )}
                      </div>

                      <div className="p-3 bg-[#120722] rounded-2xl border border-purple-900/60 mt-2 space-y-1">
                        <div className="flex items-baseline gap-2">
                          <span className="text-lg font-black text-amber-300">
                            ₦{selectedProduct.finalPrice.toLocaleString()}
                          </span>
                          {selectedProduct.price > selectedProduct.finalPrice && (
                            <span className="text-xs text-purple-400 line-through">
                              ₦{selectedProduct.price.toLocaleString()}
                            </span>
                          )}
                        </div>
                        {selectedProduct.price > selectedProduct.finalPrice && (
                          <p className="text-[11px] text-emerald-400 font-bold">
                            🎉 You Save ₦{(selectedProduct.price - selectedProduct.finalPrice).toLocaleString()} on this order
                          </p>
                        )}
                      </div>
                    </div>

                    {/* VERIFIED MERCHANT INFO CARD */}
                    <div className="p-3 bg-gradient-to-r from-purple-950/80 to-[#120722] rounded-2xl border border-purple-800/80 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Store className="w-4 h-4 text-amber-400 shrink-0" />
                          <span className="text-xs font-black text-white truncate">
                            Sold by {selectedProduct.merchantShopName || 'Naznet Verified Store'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                              getBusinessCategoryTheme(selectedProduct.businessCategory).badgePillClass
                            }`}
                          >
                            {getBusinessCategoryTheme(selectedProduct.businessCategory).typeBadgeText}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const targetProd = selectedProduct;
                              setSelectedProduct(null);
                              openBusinessProfileFromProduct(targetProd);
                            }}
                            className="px-2 py-0.5 rounded-full text-[9px] font-black bg-purple-700/60 hover:bg-purple-600 text-white border border-purple-400/40 cursor-pointer"
                          >
                            Visit {getBusinessCategoryTheme(selectedProduct.businessCategory).shortNoun} &gt;
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const prodLocVal =
                          selectedProduct.sellingLocation ||
                          selectedProduct.shopState ||
                          selectedProduct.locationState ||
                          '';
                        const badgeText = formatSellingLocationBadge(prodLocVal);
                        if (!badgeText) return null;
                        const isNw = isNationwideSellingLocation(prodLocVal);
                        return (
                          <div className="pt-0.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                isNw
                                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                                  : 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                              }`}
                            >
                              {isNw ? (
                                <Globe className="w-3 h-3 shrink-0 text-emerald-300" />
                              ) : (
                                <MapPin className="w-3 h-3 shrink-0 text-sky-300" />
                              )}
                              <span>{badgeText}</span>
                            </span>
                          </div>
                        );
                      })()}

                      {selectedProduct.merchantLocation && (
                        <p className="text-[11px] text-purple-200 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-purple-400" />
                          <span>Location: {selectedProduct.merchantLocation}</span>
                        </p>
                      )}

                      {selectedProduct.deliveryType && (
                        <p className="text-[11px] text-purple-200 flex items-center gap-1">
                          <Truck className="w-3 h-3 text-[#ff6b00]" />
                          <span>
                            Delivery: {selectedProduct.deliveryType}
                            {selectedProduct.deliveryFee && selectedProduct.deliveryFee > 0
                              ? ` (₦${selectedProduct.deliveryFee.toLocaleString()})`
                              : ''}
                          </span>
                        </p>
                      )}

                      {selectedProduct.warranty && (
                        <p className="text-[11px] text-purple-200 flex items-center gap-1">
                          <Tag className="w-3 h-3 text-emerald-400" />
                          <span>Warranty: {selectedProduct.warranty}</span>
                        </p>
                      )}

                      <div className="text-[10px] text-emerald-300/90 pt-1 border-t border-purple-900/60 flex items-start gap-1">
                        <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{selectedProduct.returnPolicy || '7 Days Return if not as described'}</span>
                      </div>
                    </div>

                    {/* Variations Selector (Color / Size / Specs) */}
                    {selectedProduct.variations && selectedProduct.variations.length > 0 && (
                      <div className="space-y-1.5 bg-[#120722] p-3 rounded-2xl border border-purple-900/60">
                        <h4 className="text-xs font-black text-purple-200 uppercase tracking-wider">
                          Select Option / Variation:
                        </h4>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {selectedProduct.variations.map((v) => {
                            const isSel = (selectedVariation || selectedProduct.variations![0]) === v;
                            return (
                              <button
                                key={v}
                                type="button"
                                onClick={() => setSelectedVariation(v)}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                                  isSel
                                    ? 'bg-[#ff6b00] text-white shadow-xs'
                                    : 'bg-purple-950/70 text-purple-300 border border-purple-800 hover:text-white'
                                }`}
                              >
                                {v}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Description */}
                    <div className="space-y-1 bg-[#120722] p-3 rounded-2xl border border-purple-900/60">
                      <h4 className="text-xs font-black text-purple-200 uppercase tracking-wider">Product Description</h4>
                      <p className="text-xs text-purple-300 leading-relaxed">{selectedProduct.description}</p>
                    </div>

                    {/* Specifications */}
                    {selectedProduct.specs && (
                      <div className="space-y-1 bg-[#120722] p-3 rounded-2xl border border-purple-900/60">
                        <h4 className="text-xs font-black text-purple-200 uppercase tracking-wider">Specifications</h4>
                        <p className="text-xs text-purple-300 leading-relaxed">{selectedProduct.specs}</p>
                      </div>
                    )}

                    {/* Quantity Selector (Hidden for Services and Out of Stock items) */}
                    {!isService && !isOutOfStock && (
                      <div className="flex items-center justify-between p-3 bg-[#120722] rounded-2xl border border-purple-900/60">
                        <span className="text-xs font-bold text-white">Quantity:</span>
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => setDetailQuantity((q) => Math.max(1, q - 1))}
                            className="w-7 h-7 rounded-xl bg-purple-900/60 text-white flex items-center justify-center font-bold"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-sm font-black text-white px-1">{detailQuantity}</span>
                          <button
                            onClick={() => {
                              const cap = isUnlimited ? 999 : selectedProduct.stock;
                              if (!isUnlimited && detailQuantity >= cap) {
                                showToast(
                                  buildOversellErrorMessage(
                                    selectedProduct.name,
                                    selectedProduct.stock,
                                    Number(selectedProduct.reservedStock || 0),
                                    detailQuantity + 1
                                  )
                                );
                                return;
                              }
                              setDetailQuantity((q) => Math.min(cap, q + 1));
                            }}
                            className="w-7 h-7 rounded-xl bg-purple-900/60 text-white flex items-center justify-center font-bold"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Modal Bottom CTA Buttons */}
            <div className="p-3 bg-[#110620] border-t border-purple-800/60 flex items-center gap-2">
              {isOwnProduct(selectedProduct) ? (
                <div
                  onClick={() => showToast(SELF_PURCHASE_TOAST_MESSAGE)}
                  className="w-full"
                >
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 rounded-2xl bg-slate-700/80 border border-slate-600/60 text-slate-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-not-allowed pointer-events-none"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {getBusinessCategoryTheme(selectedProduct.businessCategory).selfBlockLabel}
                    </span>
                  </button>
                </div>
              ) : Boolean(selectedProduct.isService) || isServiceCategory(selectedProduct.category) ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const targetProd = selectedProduct;
                      setSelectedProduct(null);
                      setServiceBookingSent(false);
                      setServiceBookingNote(
                        `Hi ${targetProd.merchantShopName || 'Vendor'}, I want to book: ${targetProd.name}`
                      );
                      setServiceBookingProduct(targetProd);
                    }}
                    className="flex-1 py-2.5 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-purple-600 text-white font-black text-xs transition active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Book Service</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBuyNow(selectedProduct)}
                    className="flex-1 py-2.5 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs shadow-md shadow-orange-950/40 hover:brightness-110 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Book via Escrow</span>
                  </button>
                </>
              ) : !Boolean(selectedProduct.unlimitedStock) && selectedProduct.stock <= 0 ? (
                <button
                  type="button"
                  disabled
                  className="w-full py-2.5 rounded-2xl bg-rose-950/70 border border-rose-700/60 text-rose-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
                >
                  <span>Out of Stock</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      handleAddToCart(selectedProduct, detailQuantity);
                      setSelectedProduct(null);
                    }}
                    className="flex-1 py-2.5 rounded-2xl bg-purple-950 border border-purple-700/60 text-purple-200 hover:text-white font-black text-xs transition active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Add to Cart</span>
                  </button>

                  <button
                    onClick={() => handleBuyNow(selectedProduct)}
                    className="flex-1 py-2.5 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs shadow-md shadow-orange-950/40 hover:brightness-110 active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Buy Now (Wallet)</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= PRODUCT PHOTO FULLSCREEN ZOOM MODAL ================= */}
      {zoomViewer && (
        <div className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#170a2a] border border-purple-700/60 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/60 flex items-center justify-between gap-2">
              <span className="text-xs font-black text-white truncate">
                {zoomViewer.title} ({zoomViewer.idx + 1}/{zoomViewer.urls.length})
              </span>
              <button
                type="button"
                onClick={() => setZoomViewer(null)}
                className="w-7 h-7 rounded-full bg-purple-900/60 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-black/70 flex items-center justify-center min-h-[260px] max-h-[65vh] overflow-auto">
              <img
                src={getDetailImageUrl(zoomViewer.urls[zoomViewer.idx])}
                alt={zoomViewer.title}
                decoding="async"
                onError={(e) =>
                  handleOptimizedImageError(e.currentTarget, zoomViewer.urls[zoomViewer.idx])
                }
                style={{ transform: `scale(${zoomScale})`, transformOrigin: 'center center' }}
                className="max-w-full max-h-[55vh] rounded-xl object-contain transition-transform duration-200"
              />
            </div>
            <div className="px-4 py-2.5 bg-[#110620] border-t border-purple-800/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {zoomViewer.urls.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomViewer({
                          ...zoomViewer,
                          idx: (zoomViewer.idx - 1 + zoomViewer.urls.length) % zoomViewer.urls.length,
                        })
                      }
                      className="w-7 h-7 rounded-lg bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomViewer({
                          ...zoomViewer,
                          idx: (zoomViewer.idx + 1) % zoomViewer.urls.length,
                        })
                      }
                      className="w-7 h-7 rounded-lg bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <span className="text-[10px] text-purple-300 font-semibold">
                  Zoom: {zoomScale.toFixed(1)}x
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                  className="px-2.5 py-1 rounded-lg bg-purple-900/70 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                  <span>Out</span>
                </button>
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                  className="px-2.5 py-1 rounded-lg bg-[#ff6b00] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>Zoom In</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SERVICE BOOKING MODAL ================= */}
      {serviceBookingProduct && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#170a2a] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/60 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#ff6b00]" />
                <h3 className="text-xs font-black text-white truncate">
                  Book Service: {serviceBookingProduct.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setServiceBookingProduct(null)}
                className="w-7 h-7 rounded-full bg-purple-900/60 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-[#23143f] border border-purple-800/50 space-y-1">
                <p className="font-black text-white">
                  {serviceBookingProduct.merchantShopName || 'Verified Service Provider'}
                </p>
                <p className="text-[#ff6b00] font-black text-sm">
                  ₦{serviceBookingProduct.finalPrice.toLocaleString()}
                </p>
                {serviceBookingProduct.merchantLocation && (
                  <p className="text-[11px] text-purple-200">{serviceBookingProduct.merchantLocation}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {serviceBookingProduct.merchantPhone && (
                  <>
                    <a
                      href={`tel:${serviceBookingProduct.merchantPhone}`}
                      className="flex-1 py-2.5 rounded-xl bg-purple-800 hover:bg-purple-700 text-white font-black text-xs flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call Provider</span>
                    </a>
                    <a
                      href={`https://wa.me/${serviceBookingProduct.merchantPhone.replace(/\D/g, '').replace(/^0/, '234')}?text=${encodeURIComponent(serviceBookingNote)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                  </>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold text-purple-300 uppercase block">
                  Booking Message / Preferred Date
                </label>
                <textarea
                  rows={2}
                  value={serviceBookingNote}
                  onChange={(e) => setServiceBookingNote(e.target.value)}
                  className="w-full px-3 py-2 bg-[#120722] border border-purple-800 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                />
                {serviceBookingSent && (
                  <p className="text-[11px] text-emerald-300 font-bold">
                    Booking request saved! You can also pay via Escrow below for 100% protection.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setServiceBookingSent(true)}
                  className="flex-1 py-2.5 rounded-xl bg-purple-900 border border-purple-700 text-white font-black text-xs cursor-pointer"
                >
                  Send Request
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = serviceBookingProduct;
                    setServiceBookingProduct(null);
                    handleBuyNow(p);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Book via Escrow</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 1: PIN VERIFICATION MODAL ================= */}
      {secretKeyPinOrder && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#170a2a] border border-amber-500/80 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center mx-auto text-amber-400">
              <Lock className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-sm font-black text-white">Enter Security PIN</h3>
              <p className="text-xs text-purple-300 mt-0.5">
                Authorize viewing Secret Key for Order <strong>#{secretKeyPinOrder.id}</strong>
              </p>
            </div>

            <form onSubmit={handleVerifyPinAndRevealKey} className="space-y-3">
              <div className="p-3 bg-black/50 border border-purple-800 rounded-2xl space-y-2">
                <span className="text-[10px] text-amber-300 font-bold uppercase tracking-wider block">
                  4-DIGIT TRANSACTION PIN
                </span>
                <input
                  type="password"
                  maxLength={4}
                  autoFocus
                  placeholder="••••"
                  value={enteredPin}
                  onChange={(e) => {
                    setEnteredPin(e.target.value.replace(/\D/g, ''));
                    setPinError(null);
                  }}
                  className="w-36 mx-auto text-center py-2 bg-black/60 border border-purple-700 rounded-xl text-xl font-mono font-black text-white tracking-[0.4em] focus:outline-none focus:border-amber-400 block"
                />
                {pinError && (
                  <p className="text-[11px] font-bold text-rose-400 mt-1">{pinError}</p>
                )}
              </div>

              <p className="text-[10px] text-purple-300 text-left bg-purple-950/60 p-2 rounded-xl border border-purple-800">
                🔒 <strong>Security Policy:</strong> Escrow keys are sensitive credentials. Never reveal your key until you have physically received and inspected your order.
              </p>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSecretKeyPinOrder(null);
                    setEnteredPin('');
                    setPinError(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-purple-950 text-purple-300 font-bold text-xs hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={enteredPin.length < 4}
                  className="flex-1 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-black text-xs transition cursor-pointer shadow-md"
                >
                  Verify & Reveal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= STEP 2: REVEALED SECRET KEY MODAL (10s AUTO-HIDE COUNTDOWN) ================= */}
      {revealedKeyOrder && isOrderBuyer(revealedKeyOrder, activeAuthUserId) && revealedKeyOrder.secretKey && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#170a2a] border border-amber-500/80 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl text-center relative overflow-hidden">
            {/* Top countdown progress banner */}
            <div className="flex items-center justify-between text-[11px] px-3 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold">
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 animate-spin" />
                <span>Auto-hiding in</span>
              </span>
              <span className="font-mono font-black text-amber-400 text-xs px-2 py-0.5 rounded-md bg-black/60">
                {revealCountdown}s
              </span>
            </div>

            <div className="w-12 h-12 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center mx-auto text-amber-400">
              <KeyRound className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-sm font-black text-white">Escrow Secret Release Key</h3>
              <p className="text-xs text-purple-300 mt-0.5">
                Order <strong>#{revealedKeyOrder.id}</strong> • {revealedKeyOrder.merchantShopName}
              </p>
            </div>

            <div className="p-4 bg-black/60 border border-amber-500/50 rounded-2xl space-y-2 shadow-inner">
              <span className="text-[10px] text-amber-300 font-bold uppercase tracking-wider block">
                YOUR 6-DIGIT CODE
              </span>
              <div className="text-3xl font-mono font-black text-white tracking-[0.25em]">
                {revealedKeyOrder.secretKey}
              </div>
              <button
                type="button"
                onClick={() => handleCopySecretKey(revealedKeyOrder.secretKey || '')}
                className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition flex items-center justify-center gap-1.5 mx-auto cursor-pointer"
              >
                {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey ? 'Copied!' : 'Copy Code'}</span>
              </button>
            </div>

            <p className="text-[11px] text-purple-200 text-left bg-purple-950/60 p-2.5 rounded-xl border border-purple-800">
              🛡️ <strong>Safety Notice:</strong> Only provide this code to <strong>{revealedKeyOrder.merchantShopName}</strong> once you have physically received and inspected your purchase.
            </p>

            <button
              type="button"
              onClick={() => setRevealedKeyOrder(null)}
              className="w-full py-2.5 rounded-xl bg-purple-900 text-white font-bold text-xs hover:bg-purple-800 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ================= DISPUTE REPORT MODAL (Problem - Kaya bai yi ba) ================= */}
      {disputeOrder && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#170a2a] border border-rose-600/80 rounded-3xl p-5 max-w-sm w-full space-y-3.5 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-400">
              <ShieldAlert className="w-5 h-5" />
              <div>
                <h3 className="text-sm font-black text-white">Problem — Kaya bai yi ba</h3>
                <p className="text-[10px] text-rose-300 font-bold">Open Dispute &amp; Freeze Escrow</p>
              </div>
            </div>

            <p className="text-xs text-purple-200">
              Reporting order <strong>#{disputeOrder.id}</strong> from <strong>{disputeOrder.merchantShopName}</strong>. Your Escrow money will NOT be released while Naznet Admin investigates.
            </p>

            <textarea
              rows={3}
              value={disputeReasonText}
              onChange={(e) => setDisputeReasonText(e.target.value)}
              placeholder="Explain what went wrong (e.g. wrong item delivered, damaged goods, rider never arrived)..."
              className="w-full p-2.5 bg-black/40 border border-purple-800 rounded-xl text-xs text-white placeholder-purple-500 focus:outline-none focus:border-rose-500"
            />

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => setDisputeOrder(null)}
                className="flex-1 py-2 rounded-xl bg-purple-950 text-purple-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitDispute}
                disabled={!disputeReasonText.trim()}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                Freeze Escrow &amp; Dispute
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= BUYER CANCEL ORDER MODAL (Refunds Escrow + Releases Reserved Stock) ================= */}
      {cancelOrderTarget && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#170a2a] border border-rose-600/80 rounded-3xl p-5 max-w-sm w-full space-y-3.5 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div>
                <h3 className="text-sm font-black text-white">Cancel Pending Order?</h3>
                <p className="text-[10px] text-rose-300 font-bold">
                  Instant Wallet Refund &amp; Stock Release
                </p>
              </div>
            </div>

            <p className="text-xs text-purple-200 leading-relaxed">
              Cancel order <strong>#{cancelOrderTarget.id}</strong> from{' '}
              <strong>{cancelOrderTarget.merchantShopName}</strong>? Your{' '}
              <strong className="text-emerald-300">
                ₦{safeAmount(cancelOrderTarget.totalAmount ?? cancelOrderTarget.escrowAmount ?? cancelOrderTarget.total, 0).toLocaleString('en-NG')}
              </strong>{' '}
              Escrow payment will be refunded to your Main Wallet and the reserved stock will return to the shop immediately.
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={isCancellingOrder}
                onClick={() => setCancelOrderTarget(null)}
                className="flex-1 py-2.5 rounded-xl bg-purple-950 text-purple-300 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={isCancellingOrder}
                onClick={handleConfirmBuyerCancelOrder}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {isCancellingOrder ? 'Cancelling...' : 'Yes, Cancel & Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= NAZNET TRANSPORT LIVE TRACKING & ORDER DETAIL MODAL ================= */}
      {trackingOrder && (() => {
        const tMeta = trackingOrder.transport || null;
        const isDeliv = trackingOrder.deliveryOption === 'delivery';
        const curStage =
          tMeta?.delivery_status ||
          trackingOrder.deliveryStatus ||
          (trackingOrder.fundsReleased ? 'completed' : 'paid_escrow');
        const curIdx = STAGE_INDEX_MAP[curStage] ?? 1;
        const isDisp = trackingOrder.escrowStatus === 'disputed' || curStage === 'disputed';
        const isDone = !isDisp && (trackingOrder.fundsReleased || curStage === 'completed');
        const isBuyerSelf = isOrderBuyer(trackingOrder, activeAuthUserId);
        const totalAmt = safeAmount(trackingOrder.totalAmount ?? trackingOrder.total, 0);
        const delivFee = safeAmount(tMeta?.delivery_fee ?? trackingOrder.deliveryFee, 0);
        const prodAmt = Math.max(0, totalAmt - delivFee);
        const countdownLabel =
          isDeliv && curStage === 'delivered' && !isDone && !isDisp
            ? formatAutoConfirmCountdown(tMeta?.delivered_at)
            : null;
        const trackRowKey = trackingOrder.dbOrderId || trackingOrder.id;

        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-[#170a2a] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
              {/* Header */}
              <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-[#ff6b00]" />
                  <div>
                    <h3 className="text-xs font-black text-white">Order Detail • #{trackingOrder.id}</h3>
                    <span className="text-[10px] text-purple-300">
                      {isDeliv ? 'Naznet Transport Live Tracking' : 'Store Pickup Order'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setTrackingOrder(null)}
                  className="w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center text-purple-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tracking Body */}
              <div className="p-4 overflow-y-auto space-y-3.5">
                {/* Summary & Delivery Address */}
                <div className="p-3 bg-[#120722] rounded-2xl border border-purple-900/60 text-xs space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-purple-400">Seller Shop:</span>
                    <span className="font-bold text-white text-right">{trackingOrder.merchantShopName}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-purple-400">Product Total:</span>
                    <span className="font-bold text-white">₦{prodAmt.toLocaleString('en-NG')}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-purple-400">
                      Delivery Fee{tMeta?.route_label ? ` (${tMeta.route_label})` : ''}:
                    </span>
                    <span className="font-black text-amber-300">₦{delivFee.toLocaleString('en-NG')}</span>
                  </div>
                  <div className="flex justify-between gap-2 pt-1 border-t border-purple-900/50">
                    <span className="text-purple-300 font-bold">Total in Escrow:</span>
                    <span className="font-black text-emerald-400">₦{totalAmt.toLocaleString('en-NG')}</span>
                  </div>

                  {isDeliv && (
                    <div className="pt-1.5 border-t border-purple-900/50 text-[11px] space-y-0.5">
                      <span className="text-[10px] font-black uppercase text-purple-400 block">
                        Delivery Address
                      </span>
                      <p className="text-white font-semibold leading-snug">
                        📍 {tMeta?.address?.fullFormatted || trackingOrder.address.fullAddress}
                      </p>
                      <p className="text-purple-300 text-[10px]">
                        Recipient: {trackingOrder.customerName} • {tMeta?.address?.phone || trackingOrder.customerPhone}
                      </p>
                    </div>
                  )}
                </div>

                {/* Rider Info Card (once assigned by Seller) */}
                {isDeliv && tMeta?.rider ? (
                  <div className="p-3 rounded-2xl bg-sky-950/50 border border-sky-500/40 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-sky-300">
                        Assigned Dispatch Rider
                      </span>
                      <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded bg-sky-500/20 text-sky-200">
                        {tMeta.rider.trackingCode}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-white">{tMeta.rider.name}</p>
                        <p className="text-[11px] font-mono text-sky-200">{tMeta.rider.phone}</p>
                      </div>
                      <a
                        href={`tel:${tMeta.rider.phone}`}
                        className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-black flex items-center gap-1"
                      >
                        <Phone className="w-3 h-3" />
                        <span>Call Rider</span>
                      </a>
                    </div>
                  </div>
                ) : isDeliv && !isDone && !isDisp ? (
                  <div className="p-2.5 rounded-xl bg-purple-950/60 border border-purple-800/60 text-[11px] text-purple-300 flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Waiting for seller to assign a dispatch rider &amp; tracking code.</span>
                  </div>
                ) : null}

                {/* Escrow Split Receipt (when Completed) */}
                {isDeliv && isDone && (
                  <div className="p-3 rounded-2xl bg-emerald-950/50 border border-emerald-500/40 text-[11px] space-y-1">
                    <span className="text-[10px] font-black uppercase text-emerald-300 block">
                      Escrow Split Released ✓
                    </span>
                    <div className="flex justify-between text-emerald-100">
                      <span>Product Amount → Seller Wallet:</span>
                      <strong className="text-white">
                        ₦{(tMeta?.escrow_split?.productAmount ?? prodAmt).toLocaleString('en-NG')}
                      </strong>
                    </div>
                    <div className="flex justify-between text-emerald-100">
                      <span>Delivery Fee (Transport / Rider):</span>
                      <strong className="text-amber-300">
                        ₦{(tMeta?.escrow_split?.deliveryFee ?? delivFee).toLocaleString('en-NG')}
                      </strong>
                    </div>
                  </div>
                )}

                {countdownLabel && (
                  <div className="p-2.5 rounded-xl bg-teal-950/60 border border-teal-500/40 text-teal-200 text-[11px] font-bold flex items-center gap-2">
                    <Clock className="w-4 h-4 text-teal-300 shrink-0" />
                    <span>{countdownLabel}</span>
                  </div>
                )}

                {isDisp && (
                  <div className="p-3 rounded-2xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs space-y-1">
                    <p className="font-black text-rose-300">⚠️ Order Disputed (Kaya bai yi ba)</p>
                    <p className="text-[11px]">
                      Escrow is FROZEN and will NOT be released until Naznet Admin resolves this issue.
                    </p>
                    {trackingOrder.disputeReason && (
                      <p className="text-[10.5px] italic text-rose-100">Reason: &ldquo;{trackingOrder.disputeReason}&rdquo;</p>
                    )}
                  </div>
                )}

                {/* 8-Step Live Tracking Timeline for Delivery Orders */}
                {isDeliv ? (
                  <div className="space-y-3 pl-1 pt-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-purple-300 block">
                      Live Delivery Timeline (8 Stages)
                    </span>
                    {DELIVERY_STAGE_FLOW.map((step, idx) => {
                      const loggedEntry = tMeta?.timeline?.find((t) => t.stage === step.stage);
                      const isStepCompleted = !isDisp && (Boolean(loggedEntry) || idx <= curIdx);
                      const isCurrent = !isDisp && idx === curIdx;

                      return (
                        <div key={step.stage} className="relative flex items-start gap-3">
                          {idx < DELIVERY_STAGE_FLOW.length - 1 && (
                            <div
                              className={`absolute left-3 top-6 w-0.5 h-8 ${
                                isStepCompleted ? 'bg-[#ff6b00]' : 'bg-purple-900/50'
                              }`}
                            />
                          )}
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 z-10 ${
                              isCurrent
                                ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-400/40'
                                : isStepCompleted
                                ? 'bg-[#ff6b00] text-white'
                                : 'bg-purple-950 text-purple-500 border border-purple-800/70'
                            }`}
                          >
                            {isStepCompleted ? <Check className="w-3 h-3 stroke-[3]" /> : idx + 1}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <h5
                                className={`text-[11.5px] font-black ${
                                  isCurrent
                                    ? 'text-amber-300'
                                    : isStepCompleted
                                    ? 'text-white'
                                    : 'text-purple-500'
                                }`}
                              >
                                {step.label}
                              </h5>
                              {loggedEntry?.timestamp && (
                                <span className="text-[9.5px] text-purple-300 font-mono shrink-0">
                                  {formatTimelineTimestamp(loggedEntry.timestamp)}
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] text-purple-300/90 mt-0.5 leading-snug">
                              {loggedEntry?.note || step.description}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-4 pl-2">
                    {trackingOrder.trackingTimeline.map((step, idx) => {
                      const isCurrent =
                        step.completed &&
                        (idx === trackingOrder.trackingTimeline.length - 1 ||
                          !trackingOrder.trackingTimeline[idx + 1].completed);
                      return (
                        <div key={idx} className="relative flex items-start gap-3">
                          {idx < trackingOrder.trackingTimeline.length - 1 && (
                            <div
                              className={`absolute left-3 top-5 w-0.5 h-10 ${
                                step.completed ? 'bg-[#ff6b00]' : 'bg-purple-900/40'
                              }`}
                            />
                          )}
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0 z-10 ${
                              step.completed
                                ? 'bg-[#ff6b00] text-white shadow-xs'
                                : 'bg-purple-950 text-purple-500 border border-purple-900/60'
                            }`}
                          >
                            {step.completed ? <Check className="w-3 h-3 stroke-[3]" /> : idx + 1}
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center justify-between">
                              <h5
                                className={`text-xs font-black ${
                                  isCurrent ? 'text-amber-300' : step.completed ? 'text-white' : 'text-purple-400'
                                }`}
                              >
                                {step.status}
                              </h5>
                              <span className="text-[10px] text-purple-400 font-mono">{step.date}</span>
                            </div>
                            <p className="text-[11px] text-purple-300 mt-0.5">{step.note}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Footer Actions: Buyer Confirm Received + Report Problem */}
              <div className="p-3 bg-[#110620] border-t border-purple-800/60 space-y-2">
                {isDeliv && isBuyerSelf && !isDone && !isDisp && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={confirmingDeliveryOrderId === trackRowKey}
                      onClick={() => handleBuyerConfirmReceived(trackingOrder)}
                      className="py-2.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {confirmingDeliveryOrderId === trackRowKey
                          ? 'Confirming...'
                          : 'Confirm Received'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTrackingOrder(null);
                        setDisputeOrder(trackingOrder);
                        setDisputeReasonText('');
                      }}
                      className="py-2.5 px-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/60 text-rose-200 font-black text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>Report Problem</span>
                    </button>
                  </div>
                )}

                <button
                  onClick={() => setTrackingOrder(null)}
                  className="w-full py-2 rounded-xl bg-purple-950 text-white font-bold text-xs hover:bg-purple-900 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Self-Purchase Blocked Alert Modal (Cart Checkout Protection) */}
      {selfPurchaseModalItems && selfPurchaseModalItems.length > 0 && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#1b0d33] border border-rose-500/50 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="p-4 bg-rose-950/40 border-b border-rose-500/30 flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5 text-rose-400" />
              </div>
              <div>
                <h4 className="text-sm font-black text-white">Self-Purchase Blocked</h4>
                <p className="text-[10px] text-rose-300 font-semibold">You cannot buy from your own shop</p>
              </div>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-purple-100 leading-relaxed font-medium">
                Wannan kaya naka ne - You cannot buy your own products. Please remove them from cart to continue.
              </p>

              <div className="p-2.5 rounded-2xl bg-[#120722] border border-purple-800/60 space-y-1.5 max-h-36 overflow-y-auto">
                <span className="text-[10px] font-black text-rose-300 uppercase tracking-wider block">
                  Your Shop Item{selfPurchaseModalItems.length > 1 ? 's' : ''} in Cart:
                </span>
                {selfPurchaseModalItems.map((it) => (
                  <div key={it.productId} className="flex items-center justify-between text-xs text-white gap-2">
                    <span className="truncate font-bold">{it.name}</span>
                    <span className="text-[10px] text-amber-300 shrink-0 font-semibold">
                      {it.merchantShopName || 'Your Shop'}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelfPurchaseModalItems(null)}
                  className="flex-1 py-2.5 rounded-xl bg-purple-950 border border-purple-800/80 text-purple-200 hover:text-white text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRemoveOwnItemsFromCart}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove My Items</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Buyer Invoice Preview / Pay with Wallet Modal */}
      {(selectedBuyerInvoice || payUnpaidBuyerInvoice) && (
        <CreateInvoiceModal
          isOpen={Boolean(selectedBuyerInvoice || payUnpaidBuyerInvoice)}
          onClose={() => {
            setSelectedBuyerInvoice(null);
            setPayUnpaidBuyerInvoice(null);
          }}
          shop={{
            shopId: (selectedBuyerInvoice || payUnpaidBuyerInvoice)?.shop_id || '',
            name: (selectedBuyerInvoice || payUnpaidBuyerInvoice)?.shop_name || 'Naznet Market Shop',
            ownerId: (selectedBuyerInvoice || payUnpaidBuyerInvoice)?.seller_id || null,
            logoUrl: (selectedBuyerInvoice || payUnpaidBuyerInvoice)?.shop_logo_url || null,
            phone: (selectedBuyerInvoice || payUnpaidBuyerInvoice)?.shop_phone || '',
            marketName: (selectedBuyerInvoice || payUnpaidBuyerInvoice)?.shop_location || '',
          }}
          products={inventory}
          currentUserId={activeAuthUserId}
          isOwnerViewing={false}
          initialPreviewInvoice={selectedBuyerInvoice}
          existingUnpaidInvoice={payUnpaidBuyerInvoice}
          onNavigateFundWallet={() => navigateTo('fund_wallet')}
          onEscrowPaymentSuccess={(paidInv) => {
            setBuyerInvoices((prev) =>
              [paidInv, ...prev.filter((r) => r.id !== paidInv.id)]
            );
            setPayUnpaidBuyerInvoice(null);
            setSelectedBuyerInvoice(paidInv);
            showToast(`Payment Held in Escrow ✓ - ${paidInv.invoice_number}`);
          }}
        />
      )}

      {/* Shop QR Camera Scanner Modal */}
      <ShopQrScannerModal
        isOpen={isQrScannerOpen}
        onClose={() => setIsQrScannerOpen(false)}
        onShopScanned={(target) => {
          setIsQrScannerOpen(false);
          setSelectedProduct(null);
          setSingleShopTarget({ ...target, returnTo: 'market' });
          navigateTo(getProfileScreenForCategory(target.businessCategory));
        }}
      />
    </div>
  );
};
