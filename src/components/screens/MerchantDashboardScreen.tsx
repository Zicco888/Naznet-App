import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  Store,
  Wallet,
  Package,
  Plus,
  KeyRound,
  CheckCircle2,
  Clock,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  AlertCircle,
  Copy,
  Check,
  Building2,
  Trash2,
  Edit2,
  Search,
  MapPin,
  X,
  Loader2,
  Phone,
  Sparkles,
  Lock,
  Unlock,
  UserCheck,
  User,
  FileText,
  ArrowLeftRight,
  MessageCircle,
  Factory,
  Sprout,
  Minus,
  AlertTriangle,
  PackagePlus,
  Truck,
  RefreshCw,
  Camera,
  QrCode,
} from 'lucide-react';
import { getCurrentNaznetUser, NaznetUserV3 } from '../../utils/userStorage';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import {
  claimEscrowOrderAtomic,
  refundEscrow,
  consumePendingRepairToast,
  fetchShopAvailableBalanceFromPocketBase,
  isCancelledOrderStatus,
  isClaimedOrDeliveredStatus,
  isPendingOrderStatus,
  purgeLegacyShopLocalStorage,
  repairUncreditedClaimedOrdersForShop,
  resolveOrderDeliveryFee,
  resolveOrderEscrowAmount,
  resolveOrderGrossShopEarnings,
  resolveOrderTotalPaid,
  ShopBalanceSnapshot,
  withdrawShopToMainWalletAtomic,
} from '../../lib/shopWallet';
import {
  TransactionChargeSettings,
  TRANSACTION_CHARGES_UPDATED_EVENT,
  calculateSellerFee,
  fetchTransactionChargeSettings,
  getCachedTransactionChargeSettings,
  resolveRecordBuyerFee,
  resolveRecordSellerFee,
} from '../../lib/transactionCharges';
import { fetchUserFreezeStatusFromSupabase } from '../../lib/accountFreeze';
import {
  getThumbnailUrl,
  handleOptimizedImageError,
  getCachedValue,
  setCachedValue,
  invalidateCachePrefix,
} from '../../lib/imageOptimization';
import {
  uploadShopDocumentToSupabase,
  saveShopDocumentUrlToSupabase,
  swapShopLogoAndOwnerInSupabase,
  setSingleShopTarget,
  mergeProductWithSupplement,
} from '../../lib/nigeriaDirectory';
import {
  ShopInvoice,
  resolveShopPhotoFields,
  fetchInvoicesForShopFromSupabase,
  fetchInvoiceByIdOrNumberFromSupabase,
  claimInvoiceEscrowWithCodeAtomic,
  buildInvoiceWhatsAppUrl,
  isSelfInvoiceRow,
} from '../../lib/shopInvoices';
import {
  fetchRawSellerOrderRowsFromSupabase,
  isMarketEscrowOrderRow,
  isSelfOrderRow,
  safeAmount,
  safeQuantity,
} from '../../lib/ordersEscrow';
import { NIGERIA_STATES_ALL } from '../../data/nigeriaDirectoryCatalog';
import { AddProductModal } from '../merchant/AddProductModal';
import {
  RIDER_VEHICLE_OPTIONS,
  RiderVehicleType,
  ShopRider,
  createShopRiderInPocketBase,
  deleteShopRiderFromPocketBase,
  fetchShopRidersFromPocketBase,
  formatClaimSplitConfirmation,
  formatVehicleTypeLabel,
  normalizeDeliveryOption,
  updateShopRiderInPocketBase,
} from '../../lib/deliverySettings';
import { MyShopQrModal } from '../modals/MyShopQrModal';
import { saveShopQrCodeToPocketBase } from '../../lib/shopQrCode';
import { CreateInvoiceModal } from '../modals/CreateInvoiceModal';
import {
  extractTransportMetaFromOrderRow,
  updateOrderDeliveryStageInSupabase,
  checkAndAutoConfirmExpiredDeliveries,
  generateTrackingCode,
  getDeliveryStageLabel,
  getDeliveryStageLightBadgeClass,
  formatAutoConfirmCountdown,
  DeliveryStage,
} from '../../lib/naznetTransport';
import {
  NAZNET_MARKET_CATEGORIES,
  getCategoryPlaceholderImage,
  isServiceCategory,
  normalizeMarketCategory,
} from '../../data/productCategories';
import {
  BusinessCategoryLabel,
  BUSINESS_CATEGORY_OPTIONS,
  normalizeBusinessCategory,
  getBusinessCategoryTheme,
  getProfileScreenForCategory,
  formatRcNumberDisplay,
  resolveShopBusinessCategory,
  resolveShopCacRcNumber,
  saveShopCategoryMetaSupplement,
  isCacRcRequiredForCategory,
} from '../../lib/businessCategories';
import {
  updateProductStockInSupabase,
  deleteProductFromSupabase,
  getInventoryStockBadge,
  computeProductStockMetrics,
} from '../../lib/shopInventory';
import {
  SELLING_LOCATION_OPTIONS,
  NATIONWIDE_SELLING_LOCATION,
  resolveShopSellingLocation,
  saveSellingLocationSupplement,
} from '../../lib/sellingLocation';
import {
  SHOP_CLOSE_REASONS,
  getShopClosedMeta,
  isShopOpen,
  toggleShopOpenStatus,
} from '../../lib/shopStatus';
import confetti from 'canvas-confetti';

const MERCHANT_PRODUCTS_PAGE_SIZE = 20;
const MAX_VENDOR_PRODUCTS = 100;
const MERCHANT_SHOP_COLUMNS =
  'id, owner_id, name, owner_name, description, category, business_type, business_category, phone, state, market_name, market, sellingLocation, selling_location, stall_number, address, cac, cac_rc_number, kyc_number, cac_verified, status, is_approved, isOpen, shop_open_state, closedAt, closedReason, logo_url, owner_photo_url, cac_certificate_url, shop_balance, available_balance, pending_escrow, created_at';
const MERCHANT_SHOP_FALLBACK_COLUMNS =
  'id, owner_id, name, description, phone, state, market_name, address, status, is_approved, isOpen, shop_open_state, closedAt, closedReason, logo_url, owner_photo_url, cac_certificate_url, shop_balance, created_at';
const MERCHANT_PRODUCT_LIST_COLUMNS =
  'id, shop_id, name, description, category, sub_category, productType, product_type, bagWeight, bag_weight, jerrycanSize, jerrycan_size, price, old_price, discount_percent, stock, reserved_stock, out_of_stock, unlimited_stock, image_url, images, condition, brand, size, color, warranty, delivery_type, delivery_fee, negotiable, sellingLocation, selling_location, status, created_at';
const MERCHANT_PRODUCT_FALLBACK_COLUMNS =
  'id, shop_id, name, description, category, price, old_price, discount_percent, stock, image_url, images, status, created_at';

export interface ShopData {
  id: string;
  owner_id: string;
  name: string;
  owner_name?: string;
  status?: string;
  is_approved?: boolean;
  isOpen?: boolean;
  shop_open_state?: string;
  closedAt?: string | null;
  closedReason?: string | null;
  description?: string;
  address?: string;
  market?: string;
  market_name?: string;
  state?: string;
  sellingLocation?: string;
  selling_location?: string;
  stall_number?: string;
  phone?: string;
  category?: string;
  business_type?: string;
  business_category?: string;
  cac_rc_number?: string;
  logo_url?: string;
  owner_photo_url?: string;
  cac_certificate_url?: string;
  cac_verified?: boolean;
  balance?: number;
  pending_balance?: number;
  pickup_note?: string;
  delivery_fee_abuja?: number;
  delivery_fee_interstate?: number;
  created_at?: string;
}

export interface ShopProduct {
  id: string;
  shop_id: string;
  name: string;
  category?: string;
  sub_category?: string;
  productType?: string;
  product_type?: string;
  bagWeight?: string;
  bag_weight?: string;
  jerrycanSize?: string;
  jerrycan_size?: string;
  price: number;
  old_price?: number;
  discount_percent?: number;
  stock: number;
  stock_units?: number;
  reserved_stock?: number;
  unlimited_stock?: boolean;
  image_url?: string;
  images?: string[];
  brand?: string;
  condition?: string;
  size?: string;
  color?: string;
  location_state?: string;
  location_market?: string;
  sellingLocation?: string;
  selling_location?: string;
  delivery_fee?: number;
  delivery_type?: string;
  warranty?: string;
  tags?: string;
  negotiable?: boolean;
  description?: string;
  created_at?: string;
}

export interface ShopOrder {
  id: string;
  shop_id?: string;
  buyer_id?: string;
  seller_id?: string;
  user_id?: string;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  buyer_phone?: string;
  merchant_id?: string;
  store_name?: string;
  product_name?: string;
  product_image?: string;
  quantity?: number;
  unit_price?: number;
  total?: number;
  total_amount?: number;
  escrow_amount?: number;
  status?: string;
  escrow_status?: string;
  secret_key?: string;
  escrow_secret_key?: string;
  escrow_claimed?: boolean;
  escrow_claimed_at?: string;
  is_claimed?: boolean;
  claimed_at?: string;
  escrow_released_amount?: number;
  items?: any;
  created_at?: string;
}

export const MerchantDashboardScreen: React.FC = () => {
  const { user, navigateTo, fetchSupabaseUserData, fetchUserTransactionsFromSupabase } = useApp();
  const [currentUser] = useState<NaznetUserV3>(() => getCurrentNaznetUser());

  // Shop state
  const [myShop, setMyShop] = useState<ShopData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isCreatingShop, setIsCreatingShop] = useState<boolean>(false);

  // Tabs & Filters
  const [activeTab, setActiveTab] = useState<'orders' | 'products' | 'riders' | 'wallet' | 'settings'>('orders');
  const [orderFilter, setOrderFilter] = useState<'all' | 'pending' | 'completed' | 'cancelled' | 'invoices'>('pending');

  // Shop Riders (Goods Transport) — strictly isolated to this shop
  const [shopRiders, setShopRiders] = useState<ShopRider[]>([]);
  const [isLoadingRiders, setIsLoadingRiders] = useState<boolean>(false);
  const [editingRiderId, setEditingRiderId] = useState<string | null>(null);
  const [riderNameInput, setRiderNameInput] = useState<string>('');
  const [riderPhoneInput, setRiderPhoneInput] = useState<string>('');
  const [riderVehicleInput, setRiderVehicleInput] = useState<RiderVehicleType>('Napep');
  const [riderPlateInput, setRiderPlateInput] = useState<string>('');
  const [riderPhotoInput, setRiderPhotoInput] = useState<string>('');
  const [isUploadingRiderPhoto, setIsUploadingRiderPhoto] = useState<boolean>(false);
  const [isSavingRider, setIsSavingRider] = useState<boolean>(false);
  const [deletingRiderId, setDeletingRiderId] = useState<string | null>(null);

  // My Shop QR Code modal & PocketBase save state
  const [isShopQrModalOpen, setIsShopQrModalOpen] = useState<boolean>(false);
  const [isGeneratingShopQr, setIsGeneratingShopQr] = useState<boolean>(false);

  // Live Naznet Transaction Charge Settings (Seller Tiered Charges)
  const [chargeSettings, setChargeSettings] = useState<TransactionChargeSettings>(() =>
    getCachedTransactionChargeSettings()
  );

  useEffect(() => {
    let active = true;
    fetchTransactionChargeSettings().then((settingsRes) => {
      if (active) setChargeSettings(settingsRes.settings);
    });
    const onChargesUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<TransactionChargeSettings>).detail;
      setChargeSettings(detail || getCachedTransactionChargeSettings());
    };
    window.addEventListener(TRANSACTION_CHARGES_UPDATED_EVENT, onChargesUpdated);
    return () => {
      active = false;
      window.removeEventListener(TRANSACTION_CHARGES_UPDATED_EVENT, onChargesUpdated);
    };
  }, []);

  // Shop Products, Orders & Invoices (Strictly isolated by shop_id)
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [shopInvoices, setShopInvoices] = useState<ShopInvoice[]>([]);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState<boolean>(false);
  const [previewInvoiceTarget, setPreviewInvoiceTarget] = useState<ShopInvoice | null>(null);
  const [payExistingInvoiceTarget, setPayExistingInvoiceTarget] = useState<ShopInvoice | null>(null);
  const [escrowCodeModalInvoice, setEscrowCodeModalInvoice] = useState<ShopInvoice | null>(null);
  const [escrowDigits, setEscrowDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [isClaimingInvoiceCode, setIsClaimingInvoiceCode] = useState<boolean>(false);
  const [invoiceCodeError, setInvoiceCodeError] = useState<string | null>(null);
  const escrowDigitRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [isSwappingPhotos, setIsSwappingPhotos] = useState<boolean>(false);

  // Naznet Transport Seller Dispatch & Rider Assignment state
  const [updatingDeliveryOrderId, setUpdatingDeliveryOrderId] = useState<string | null>(null);
  const [riderForms, setRiderForms] = useState<
    Record<string, { name: string; phone: string; trackingCode: string }>
  >({});

  // Create Shop Form state (EMPTY by default - clean data)
  const [newShopName, setNewShopName] = useState('');
  const [newShopAddress, setNewShopAddress] = useState('');
  const [newShopPhone, setNewShopPhone] = useState(currentUser.phone || user.phoneNumber || '');
  const [newShopCategory, setNewShopCategory] = useState('Phones & Accessories');
  const [newShopDesc, setNewShopDesc] = useState('');
  const [createShopError, setCreateShopError] = useState<string | null>(null);
  const [isSubmittingShop, setIsSubmittingShop] = useState<boolean>(false);

  // Add / Edit Product & Inventory Management state
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ShopProduct | null>(null);
  const [inventoryFilter, setInventoryFilter] = useState<
    'all' | 'in_stock' | 'low_stock' | 'out_of_stock'
  >('all');
  const [inventorySearchQuery, setInventorySearchQuery] = useState<string>('');
  const [inventorySort, setInventorySort] = useState<
    'newest' | 'name_asc' | 'price_asc' | 'price_desc' | 'stock_asc'
  >('newest');
  const [restockProduct, setRestockProduct] = useState<ShopProduct | null>(null);
  const [restockAddQty, setRestockAddQty] = useState<string>('5');
  const [restockCostPrice, setRestockCostPrice] = useState<string>('');
  const [restockError, setRestockError] = useState<string | null>(null);
  const [isSavingRestock, setIsSavingRestock] = useState<boolean>(false);
  const [quickUpdatingStockId, setQuickUpdatingStockId] = useState<string | null>(null);
  const [deleteConfirmProduct, setDeleteConfirmProduct] = useState<ShopProduct | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState<boolean>(false);
  const [resolvedOwnerId, setResolvedOwnerId] = useState<string>('');

  // Products pagination (20 per page + Load More, up to 100 products per vendor)
  const [productsOffset, setProductsOffset] = useState(0);
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState(false);

  // Secret key verification & Seller Cancel Order modal
  const [secretKeys, setSecretKeys] = useState<Record<string, string>>({});
  const [claimingOrderId, setClaimingOrderId] = useState<string | null>(null);
  const [cancelSellerOrderTarget, setCancelSellerOrderTarget] = useState<any | null>(null);
  const [isCancellingSellerOrder, setIsCancellingSellerOrder] = useState(false);
  const [secretKeyFeedback, setSecretKeyFeedback] = useState<{
    orderId: string;
    success: boolean;
    message: string;
  } | null>(null);

  // Withdraw state
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawFeedback, setWithdrawFeedback] = useState<string | null>(null);
  const [isSubmittingWithdraw, setIsSubmittingWithdraw] = useState<boolean>(false);
  const [shopBalanceSnapshot, setShopBalanceSnapshot] = useState<ShopBalanceSnapshot>({
    availableBalance: 0,
    shopBalance: 0,
    completedOrdersTotal: 0,
    pendingEscrowTotal: 0,
    withdrawnTotal: 0,
    hasShopAvailableColumn: false,
    migrationSqlNeeded: false,
    walletTransactions: [],
    withdrawals: [],
  });
  const [copiedStoreLink, setCopiedStoreLink] = useState(false);

  // Edit Shop / 3-Photo Upload States
  const [editOwnerName, setEditOwnerName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editState, setEditState] = useState('FCT Abuja');
  const [editMarketName, setEditMarketName] = useState('');
  const [editSellingLocation, setEditSellingLocation] = useState<string>(NATIONWIDE_SELLING_LOCATION);
  const [editStallNumber, setEditStallNumber] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editBusinessCategory, setEditBusinessCategory] = useState<BusinessCategoryLabel>('Market Shop');
  const [editCacRcNumber, setEditCacRcNumber] = useState('');
  const [editLogoUrl, setEditLogoUrl] = useState('');
  const [editOwnerPhotoUrl, setEditOwnerPhotoUrl] = useState('');
  const [editCacUrl, setEditCacUrl] = useState('');
  const [uploadingSlot, setUploadingSlot] = useState<'logo' | 'owner' | 'cac' | null>(null);
  const [isSavingShopProfile, setIsSavingShopProfile] = useState(false);
  const [shopEditFeedback, setShopEditFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Shop Open / Close (Lock Shop) state
  const [shopStatusConfirmAction, setShopStatusConfirmAction] = useState<'open' | 'close' | null>(null);
  const [closeShopReason, setCloseShopReason] = useState('');
  const [isTogglingShopStatus, setIsTogglingShopStatus] = useState(false);

  // Toast notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const handleConfirmShopOpenClose = useCallback(async () => {
    if (!myShop?.id || !shopStatusConfirmAction || isTogglingShopStatus) return;
    const nextIsOpen = shopStatusConfirmAction === 'open';
    setIsTogglingShopStatus(true);
    try {
      const res = await toggleShopOpenStatus({
        shopId: myShop.id,
        isOpen: nextIsOpen,
        closedReason: nextIsOpen ? '' : closeShopReason,
        isAdmin: false,
      });
      if (!res.success) {
        showToast(res.message || 'Could not update shop status.');
        return;
      }
      setMyShop((prev) =>
        prev
          ? {
              ...prev,
              isOpen: res.isOpen,
              shop_open_state: res.isOpen ? 'open' : 'closed',
              closedAt: res.closedAt,
              closedReason: res.closedReason,
            }
          : prev
      );
      setShopStatusConfirmAction(null);
      setCloseShopReason('');
      showToast(res.message);
    } finally {
      setIsTogglingShopStatus(false);
    }
  }, [myShop?.id, shopStatusConfirmAction, isTogglingShopStatus, closeShopReason, showToast]);

  const resolvedShopOwnerIdStr = useMemo(() => {
    const raw = myShop?.owner_id || resolvedOwnerId || currentUser?.id || user?.id;
    return raw !== undefined && raw !== null && String(raw).trim() !== '' ? String(raw) : null;
  }, [myShop?.owner_id, resolvedOwnerId, currentUser?.id, user?.id]);

  const isOrderSelfPurchase = useCallback(
    (o: any) =>
      isSelfOrderRow(
        o,
        resolvedShopOwnerIdStr,
        myShop?.phone || currentUser?.phone || user?.phoneNumber
      ),
    [resolvedShopOwnerIdStr, myShop?.phone, currentUser?.phone, user?.phoneNumber]
  );

  const isInvoiceSelfPurchase = useCallback(
    (inv: ShopInvoice) =>
      isSelfInvoiceRow(
        inv,
        resolvedShopOwnerIdStr,
        myShop?.phone || currentUser?.phone || user?.phoneNumber
      ),
    [resolvedShopOwnerIdStr, myShop?.phone, currentUser?.phone, user?.phoneNumber]
  );

  // Exclude Self-Orders (buyer_id === seller_id) from My Orders count, Pending Escrow, and My Sales total
  const validOrders = useMemo(() => {
    return orders.filter((o) => !isOrderSelfPurchase(o));
  }, [orders, isOrderSelfPurchase]);

  // Escrow & Order computations (strictly excluding self-orders)
  const pendingOrders = useMemo(() => {
    return validOrders.filter((o) =>
      isPendingOrderStatus(o.status, o.escrow_status, o.escrow_claimed || o.is_claimed)
    );
  }, [validOrders]);

  const completedOrders = useMemo(() => {
    return validOrders.filter((o) =>
      isClaimedOrDeliveredStatus(o.status, o.escrow_status, o.escrow_claimed || o.is_claimed)
    );
  }, [validOrders]);

  const cancelledOrders = useMemo(() => {
    return validOrders.filter((o) =>
      isCancelledOrderStatus(o.status, o.escrow_status)
    );
  }, [validOrders]);

  const pendingEscrowTotal = useMemo(() => {
    return pendingOrders.reduce((sum, o) => sum + resolveOrderEscrowAmount(o), 0);
  }, [pendingOrders]);

  // My Sales: sum of VALID non-cancelled order amounts (strictly excluding self-orders & cancelled orders)
  const mySalesTotal = useMemo(() => {
    return validOrders
      .filter((o) => !isCancelledOrderStatus(o.status, o.escrow_status))
      .reduce((sum, o) => sum + resolveOrderEscrowAmount(o), 0);
  }, [validOrders]);

  // Available Shop Balance strictly from Supabase (orders - SHOP_WITHDRAW transactions, ZERO localStorage)
  const shopAvailable = Math.max(0, Number(shopBalanceSnapshot.availableBalance) || 0);

  // Pending Escrow as safe NUMBER (defaults to 0, never displays 'NO' or 'NaN')
  const shopPending = Math.max(0, isNaN(pendingEscrowTotal) ? 0 : pendingEscrowTotal);

  const shopPendingFormatted = `₦${shopPending.toLocaleString('en-NG')}`;
  const shopAvailableFormatted = `₦${shopAvailable.toLocaleString('en-NG')}`;

  // Resolve user's actual Supabase UUID
  const getResolvedUserId = useCallback(async (): Promise<string> => {
    const rawId = currentUser?.id || user?.id || (typeof window !== 'undefined' && (window as any).appState?.currentUserId);
    const isUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(rawId || '');
    if (isUuid) {
      return rawId;
    }

    let lookupKey = rawId;
    if (!lookupKey || lookupKey === 'guest') {
      const curr = getCurrentNaznetUser();
      lookupKey = curr.phone || curr.email || curr.id;
    }

    if (lookupKey) {
      try {
        const { data: dbUser } = await supabase
          .from('users')
          .select('id')
          .or(`phone.eq.${lookupKey},email.eq.${lookupKey.toLowerCase()}`)
          .maybeSingle();
        if (dbUser?.id) {
          return dbUser.id;
        }
      } catch (err) {
        console.log('Error looking up user id:', err);
      }
    }
    return lookupKey || '';
  }, [user?.id, currentUser?.id]);

  // Load My Shop from Supabase: supabase.from('shops').select('*').eq('owner_id', currentUser.id).single()
  // Load My Shop strictly from Supabase by owner_id = currentUser.id
  const loadMyShop = useCallback(async () => {
    setIsLoading(true);
    try {
      const targetUserId = await getResolvedUserId();
      if (targetUserId) {
        setResolvedOwnerId(targetUserId);
      }
      if (!targetUserId) {
        setMyShop(null);
        setProducts([]);
        setOrders([]);
        setIsLoading(false);
        return;
      }

      // 1. Fetch shop row with explicit lightweight columns (NO select('*'))
      let { data, error } = await supabase
        .from('shops')
        .select(MERCHANT_SHOP_COLUMNS)
        .eq('owner_id', targetUserId)
        .maybeSingle();

      if (error) {
        const fbShop = await supabase
          .from('shops')
          .select(MERCHANT_SHOP_FALLBACK_COLUMNS)
          .eq('owner_id', targetUserId)
          .maybeSingle();
        data = fbShop.data as any;
        error = fbShop.error;
      }

      if (error) {
        console.log('Supabase shops fetch note:', error.message);
      }

      if (data) {
        const resolvedPhotos = resolveShopPhotoFields(data);
        const resolvedCat = resolveShopBusinessCategory(data, user?.businessCategory);
        const resolvedRc = resolveShopCacRcNumber(data, user?.cacRcNumber);
        const resolvedSellingLoc = resolveShopSellingLocation(
          data,
          data.state || NATIONWIDE_SELLING_LOCATION
        );
        setMyShop({
          ...data,
          business_category: resolvedCat,
          cac_rc_number: resolvedRc || undefined,
          sellingLocation: resolvedSellingLoc || undefined,
          selling_location: resolvedSellingLoc || undefined,
          logo_url: resolvedPhotos.logoUrl || undefined,
          owner_photo_url: resolvedPhotos.ownerPhotoUrl || undefined,
          cac_certificate_url: resolvedPhotos.cacCertificateUrl || undefined,
        });
        setEditOwnerName(data.owner_name || currentUser.name || user.fullName || '');
        setEditPhone(data.phone || '');
        setEditState(data.state || 'FCT Abuja');
        setEditMarketName(data.market_name || data.market || '');
        setEditSellingLocation(resolvedSellingLoc || NATIONWIDE_SELLING_LOCATION);
        setEditStallNumber(data.stall_number || data.address || '');
        setEditDesc(data.description || '');
        setEditBusinessCategory(resolvedCat);
        setEditCacRcNumber(resolvedRc);
        setEditLogoUrl(resolvedPhotos.logoUrl || '');
        setEditOwnerPhotoUrl(resolvedPhotos.ownerPhotoUrl || '');
        setEditCacUrl(resolvedPhotos.cacCertificateUrl || '');

        // Fetch paginated products (20 at a time, 5-min cache) & invoices strictly from Supabase for THIS shop
        const cacheKey = `merchant_products_${data.id}`;
        const cachedProds = getCachedValue<{ items: ShopProduct[]; hasMore: boolean; offset: number }>(cacheKey);

        const fetchFirstProductsPage = async (): Promise<{ items: ShopProduct[]; hasMore: boolean; offset: number }> => {
          if (cachedProds) return cachedProds;
          let { data: dbProds, error: pErr } = await supabase
            .from('products')
            .select(MERCHANT_PRODUCT_LIST_COLUMNS)
            .eq('shop_id', data.id)
            .order('created_at', { ascending: false })
            .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1);
          if (pErr) {
            const fbP = await supabase
              .from('products')
              .select(MERCHANT_PRODUCT_FALLBACK_COLUMNS)
              .eq('shop_id', data.id)
              .order('created_at', { ascending: false })
              .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1);
            dbProds = fbP.data as any;
          }
          const rows = Array.isArray(dbProds) ? dbProds.map((p) => mergeProductWithSupplement(p)) : [];
          const pack = {
            items: rows,
            hasMore: rows.length === MERCHANT_PRODUCTS_PAGE_SIZE,
            offset: rows.length,
          };
          setCachedValue(cacheKey, pack, 300_000);
          return pack;
        };

        const [prodsPack, invRes] = await Promise.all([
          fetchFirstProductsPage(),
          fetchInvoicesForShopFromSupabase(data.id, data.owner_id || targetUserId),
        ]);

        setProducts(prodsPack.items);
        setHasMoreProducts(prodsPack.hasMore);
        setProductsOffset(prodsPack.offset);
        setShopInvoices(invRes.invoices);

        // Fetch orders strictly from Supabase filtered to THIS seller/shop ONLY (never unfiltered select(*))
        const dbOrders = await fetchRawSellerOrderRowsFromSupabase(targetUserId, data.id);

        const filterForThisShop = (rows: any[]) =>
          rows.filter((o: any) => {
            if (!isMarketEscrowOrderRow(o)) return false;
            if (o.seller_id && (o.seller_id === targetUserId || o.seller_id === data.owner_id)) return true;
            if (o.shop_id && o.shop_id === data.id) return true;
            if (o.merchant_id && (o.merchant_id === targetUserId || o.merchant_id === data.owner_id)) return true;
            if (o.store_name && o.store_name.trim().toLowerCase() === data.name.trim().toLowerCase()) return true;
            if (Array.isArray(o.items)) {
              return o.items.some(
                (it: any) =>
                  it.shop_id === data.id ||
                  it.seller_id === targetUserId ||
                  (it.shop_name && it.shop_name.trim().toLowerCase() === data.name.trim().toLowerCase())
              );
            }
            return false;
          });

        const myShopOrders = filterForThisShop(dbOrders);
        setOrders(myShopOrders);

        // Auto-confirm any Delivered orders past the 24-hour window (if not disputed)
        const autoRes = await checkAndAutoConfirmExpiredDeliveries(myShopOrders);
        if (autoRes.autoConfirmedCount > 0) {
          showToast(
            `${autoRes.autoConfirmedCount} delivered order(s) auto-confirmed after 24h — Escrow released ✓`
          );
          const refreshedAfterAuto = await fetchRawSellerOrderRowsFromSupabase(targetUserId, data.id);
          setOrders(filterForThisShop(refreshedAfterAuto));
        }

        // Auto-repair any stuck claimed orders (e.g. #ed4b8286) that lack an escrow_claim ledger entry
        const repairRes = await repairUncreditedClaimedOrdersForShop({
          shopId: data.id,
          ownerId: data.owner_id || targetUserId,
          shopName: data.name,
        });
        const pendingRepairToast = consumePendingRepairToast(data.id);
        if (repairRes.repairedCount > 0 || pendingRepairToast) {
          showToast(repairRes.message || pendingRepairToast || 'Repaired claimed escrow balance ✓');
          const refreshedOrders = await fetchRawSellerOrderRowsFromSupabase(targetUserId, data.id);
          setOrders(filterForThisShop(refreshedOrders));
        }

        // Fetch authoritative Shop Available Balance & ledger strictly from Supabase
        const balanceSnapshot = await fetchShopAvailableBalanceFromPocketBase({
          shopId: data.id,
          ownerId: data.owner_id || targetUserId,
          shopName: data.name,
        });
        setShopBalanceSnapshot(balanceSnapshot);
      } else {
        // User has NO shop in Supabase -> Show "You don't have a shop yet"
        setMyShop(null);
        setProducts([]);
        setOrders([]);
        setShopBalanceSnapshot({
          availableBalance: 0,
          shopBalance: 0,
          completedOrdersTotal: 0,
          pendingEscrowTotal: 0,
          withdrawnTotal: 0,
          hasShopAvailableColumn: false,
          migrationSqlNeeded: false,
          walletTransactions: [],
          withdrawals: [],
        });
      }
    } catch (err) {
      console.log('Error loading shop from Supabase:', err);
      setMyShop(null);
      setProducts([]);
      setOrders([]);
    } finally {
      setIsLoading(false);
    }
  }, [getResolvedUserId]);

  useEffect(() => {
    loadMyShop();
  }, [loadMyShop]);

  useEffect(() => {
    const onWalletRepaired = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.message) {
        showToast(detail.message);
      }
      loadMyShop();
    };
    const onInvoiceUpdated = (ev: Event) => {
      const updatedInv = (ev as CustomEvent)?.detail;
      if (updatedInv && updatedInv.id) {
        setShopInvoices((prev) =>
          prev.map((row) =>
            row.id === updatedInv.id || row.invoice_number === updatedInv.invoice_number
              ? { ...row, ...updatedInv }
              : row
          )
        );
      }
    };
    const onShopProductsUpdated = async () => {
      if (!myShop?.id) return;
      invalidateCachePrefix(`merchant_products_${myShop.id}`);
      let { data: freshProds, error: pErr } = await supabase
        .from('products')
        .select(MERCHANT_PRODUCT_LIST_COLUMNS)
        .eq('shop_id', myShop.id)
        .order('created_at', { ascending: false })
        .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1);
      if (pErr) {
        const fb = await supabase
          .from('products')
          .select(MERCHANT_PRODUCT_FALLBACK_COLUMNS)
          .eq('shop_id', myShop.id)
          .order('created_at', { ascending: false })
          .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1);
        freshProds = fb.data as any;
      }
      if (Array.isArray(freshProds)) {
        const mapped = freshProds.map((p) => mergeProductWithSupplement(p));
        setProducts(mapped);
        setProductsOffset(mapped.length);
        setHasMoreProducts(mapped.length === MERCHANT_PRODUCTS_PAGE_SIZE);
        setCachedValue(
          `merchant_products_${myShop.id}`,
          { items: mapped, hasMore: mapped.length === MERCHANT_PRODUCTS_PAGE_SIZE, offset: mapped.length },
          300_000
        );
      }
    };
    window.addEventListener('naznet_shop_wallet_repaired', onWalletRepaired);
    window.addEventListener('naznet_invoice_updated', onInvoiceUpdated);
    window.addEventListener('naznet_shop_products_updated', onShopProductsUpdated);

    return () => {
      window.removeEventListener('naznet_shop_wallet_repaired', onWalletRepaired);
      window.removeEventListener('naznet_invoice_updated', onInvoiceUpdated);
      window.removeEventListener('naznet_shop_products_updated', onShopProductsUpdated);
    };
  }, [loadMyShop, showToast, myShop?.id, myShop?.owner_id]);

  // 30-second gentle polling ONLY while viewing Orders tab (ZERO polling on products!)
  useEffect(() => {
    if (!myShop?.id || activeTab !== 'orders') return;
    const timer = setInterval(async () => {
      try {
        const targetUid = resolvedOwnerId || myShop.owner_id || '';
        const [freshOrders, invRes] = await Promise.all([
          targetUid ? fetchRawSellerOrderRowsFromSupabase(targetUid, myShop.id, 20) : Promise.resolve([]),
          fetchInvoicesForShopFromSupabase(myShop.id, myShop.owner_id),
        ]);
        if (targetUid) {
          setOrders(freshOrders.filter((o: any) => isMarketEscrowOrderRow(o)));
        }
        setShopInvoices(invRes.invoices);
      } catch {
        // non-blocking
      }
    }, 30_000);
    return () => clearInterval(timer);
  }, [activeTab, myShop?.id, myShop?.owner_id, resolvedOwnerId]);

  // Load Shop Riders for this shop whenever shop loads or Riders tab opens
  const loadShopRiders = useCallback(async (shopId: string) => {
    if (!shopId) return;
    setIsLoadingRiders(true);
    try {
      const list = await fetchShopRidersFromPocketBase(shopId);
      setShopRiders(list);
    } finally {
      setIsLoadingRiders(false);
    }
  }, []);

  useEffect(() => {
    if (myShop?.id) {
      loadShopRiders(myShop.id);
    }
  }, [myShop?.id, loadShopRiders]);

  const resetRiderForm = () => {
    setEditingRiderId(null);
    setRiderNameInput('');
    setRiderPhoneInput('');
    setRiderVehicleInput('Napep');
    setRiderPlateInput('');
    setRiderPhotoInput('');
  };

  const handleRiderPhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !myShop?.id) return;
    setIsUploadingRiderPhoto(true);
    try {
      const uploadRes = await uploadShopDocumentToSupabase(myShop.id, 'owner', file);
      if (uploadRes.publicUrl) {
        setRiderPhotoInput(uploadRes.publicUrl);
      } else {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            setRiderPhotoInput(reader.result);
          }
        };
        reader.readAsDataURL(file);
      }
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setRiderPhotoInput(reader.result);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingRiderPhoto(false);
    }
  };

  const handleSaveShopRider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myShop?.id) return;
    if (!riderNameInput.trim() || !riderPhoneInput.trim()) {
      showToast('Enter Rider Name and Phone Number.');
      return;
    }
    setIsSavingRider(true);
    try {
      if (editingRiderId) {
        const res = await updateShopRiderInPocketBase(myShop.id, editingRiderId, {
          name: riderNameInput.trim(),
          phone: riderPhoneInput.trim(),
          vehicleType: riderVehicleInput,
          plateNumber: riderPlateInput.trim(),
          photo: riderPhotoInput.trim() || undefined,
        });
        if (res.success && res.rider) {
          setShopRiders((prev) =>
            prev.map((r) => (r.id === editingRiderId ? res.rider! : r))
          );
          resetRiderForm();
          showToast('Rider updated ✓');
        } else {
          showToast(res.error || 'Could not update rider.');
        }
      } else {
        const res = await createShopRiderInPocketBase({
          shop: myShop.id,
          name: riderNameInput.trim(),
          phone: riderPhoneInput.trim(),
          vehicleType: riderVehicleInput,
          plateNumber: riderPlateInput.trim(),
          photo: riderPhotoInput.trim() || undefined,
        });
        if (res.success && res.rider) {
          setShopRiders((prev) => [res.rider!, ...prev]);
          resetRiderForm();
          showToast('Rider added to your shop ✓');
        } else {
          showToast(res.error || 'Could not add rider.');
        }
      }
    } finally {
      setIsSavingRider(false);
    }
  };

  const handleStartEditRider = (rider: ShopRider) => {
    setEditingRiderId(rider.id);
    setRiderNameInput(rider.name);
    setRiderPhoneInput(rider.phone);
    setRiderVehicleInput(rider.vehicleType);
    setRiderPlateInput(rider.plateNumber || '');
    setRiderPhotoInput(rider.photo || '');
  };

  const handleDeleteShopRider = async (riderId: string) => {
    if (!myShop?.id || deletingRiderId) return;
    setDeletingRiderId(riderId);
    try {
      const res = await deleteShopRiderFromPocketBase(myShop.id, riderId);
      if (res.success) {
        setShopRiders((prev) => prev.filter((r) => r.id !== riderId));
        if (editingRiderId === riderId) resetRiderForm();
        showToast('Rider removed ✓');
      } else {
        showToast(res.error || 'Could not remove rider.');
      }
    } finally {
      setDeletingRiderId(null);
    }
  };

  const handleLoadMoreMerchantProducts = async () => {
    if (!myShop?.id || isLoadingMoreProducts || !hasMoreProducts) return;
    setIsLoadingMoreProducts(true);
    try {
      let { data: pageRows, error: pErr } = await supabase
        .from('products')
        .select(MERCHANT_PRODUCT_LIST_COLUMNS)
        .eq('shop_id', myShop.id)
        .order('created_at', { ascending: false })
        .range(productsOffset, productsOffset + MERCHANT_PRODUCTS_PAGE_SIZE - 1);
      if (pErr) {
        const fb = await supabase
          .from('products')
          .select(MERCHANT_PRODUCT_FALLBACK_COLUMNS)
          .eq('shop_id', myShop.id)
          .order('created_at', { ascending: false })
          .range(productsOffset, productsOffset + MERCHANT_PRODUCTS_PAGE_SIZE - 1);
        pageRows = fb.data as any;
      }
      const rows = Array.isArray(pageRows) ? pageRows.map((p) => mergeProductWithSupplement(p)) : [];
      setProducts((prev) => {
        const seen = new Set(prev.map((x) => String(x.id)));
        const nextList = [...prev, ...rows.filter((x) => !seen.has(String(x.id)))];
        setCachedValue(
          `merchant_products_${myShop.id}`,
          {
            items: nextList,
            hasMore: rows.length === MERCHANT_PRODUCTS_PAGE_SIZE,
            offset: productsOffset + rows.length,
          },
          300_000
        );
        return nextList;
      });
      setProductsOffset((o) => o + rows.length);
      setHasMoreProducts(rows.length === MERCHANT_PRODUCTS_PAGE_SIZE);
    } catch (err) {
      console.warn('Load more merchant products note:', err);
    } finally {
      setIsLoadingMoreProducts(false);
    }
  };

  // Aggregate reserved quantities from Seller's live Pending Escrow orders (fallback for pre-migration / legacy pending orders)
  const pendingReservedMap = useMemo(() => {
    const byId = new Map<string, number>();
    const byName = new Map<string, number>();
    pendingOrders.forEach((ord: any) => {
      const itemsList = Array.isArray(ord.items) && ord.items.length > 0
        ? ord.items
        : [
            {
              product_id: ord.product_id,
              name: ord.product_name,
              quantity: ord.quantity ?? 1,
            },
          ];
      itemsList.forEach((it: any) => {
        const q = Math.max(0, Math.round(Number(it?.qty ?? it?.quantity ?? 0)));
        if (q <= 0) return;
        const pid = it?.product_id ?? it?.productId ?? null;
        if (pid !== null && pid !== undefined && String(pid).trim()) {
          const key = String(pid).trim();
          byId.set(key, (byId.get(key) || 0) + q);
        }
        const nm = String(it?.name || it?.product_name || '').trim().toLowerCase();
        if (nm) {
          byName.set(nm, (byName.get(nm) || 0) + q);
        }
      });
    });
    return { byId, byName };
  }, [pendingOrders]);

  const getProductStockMetrics = useCallback(
    (p: ShopProduct) => {
      const pendingById = pendingReservedMap.byId.get(String(p.id)) || 0;
      const pendingByName =
        pendingById === 0 && p.name
          ? pendingReservedMap.byName.get(p.name.trim().toLowerCase()) || 0
          : 0;
      const fallbackPending = pendingById || pendingByName;
      return computeProductStockMetrics(p, fallbackPending);
    },
    [pendingReservedMap]
  );

  // Inventory Summary Stats & Filtered Product List (Strictly based on available_stock = stock - reserved_stock)
  const inventoryStats = useMemo(() => {
    let totalStockValue = 0;
    let inStockCount = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalReservedUnits = 0;

    products.forEach((p) => {
      const isServ = isServiceCategory(p.category);
      const isUnlim = Boolean(p.unlimited_stock) || isServ;
      const metrics = getProductStockMetrics(p);
      const unitPrice = Math.max(0, Number(p.price || 0));

      if (isUnlim) {
        inStockCount += 1;
      } else {
        totalStockValue += metrics.stock * unitPrice;
        totalReservedUnits += metrics.reservedStock;
        if (metrics.availableStock <= 0) {
          outOfStockCount += 1;
        } else {
          inStockCount += 1;
          if (metrics.availableStock <= 5) {
            lowStockCount += 1;
          }
        }
      }
    });

    return {
      totalProducts: products.length,
      totalStockValue,
      inStockCount,
      lowStockCount,
      outOfStockCount,
      totalReservedUnits,
    };
  }, [products, getProductStockMetrics]);

  const filteredInventoryProducts = useMemo(() => {
    const q = inventorySearchQuery.trim().toLowerCase();

    const filtered = products.filter((p) => {
      const isServ = isServiceCategory(p.category);
      const isUnlim = Boolean(p.unlimited_stock) || isServ;
      const { availableStock } = getProductStockMetrics(p);

      let matchesFilter = true;
      if (inventoryFilter === 'in_stock') matchesFilter = isUnlim || availableStock > 0;
      else if (inventoryFilter === 'low_stock')
        matchesFilter = !isUnlim && availableStock > 0 && availableStock <= 5;
      else if (inventoryFilter === 'out_of_stock') matchesFilter = !isUnlim && availableStock <= 0;
      if (!matchesFilter) return false;

      if (!q) return true;
      const haystack = [
        p.name,
        p.category,
        p.sub_category,
        p.description,
        p.brand,
        p.tags,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    if (inventorySort === 'newest') {
      return [...filtered].sort((a, b) => {
        const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
        const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
        if (ta && tb && ta !== tb) return tb - ta;
        return 0;
      });
    }

    if (inventorySort === 'name_asc') {
      return [...filtered].sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
      );
    }

    if (inventorySort === 'price_asc') {
      return [...filtered].sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    }

    if (inventorySort === 'price_desc') {
      return [...filtered].sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
    }

    if (inventorySort === 'stock_asc') {
      return [...filtered].sort((a, b) => {
        const aUnlim = Boolean(a.unlimited_stock) || isServiceCategory(a.category);
        const bUnlim = Boolean(b.unlimited_stock) || isServiceCategory(b.category);
        const aQty = aUnlim ? Number.MAX_SAFE_INTEGER : getProductStockMetrics(a).availableStock;
        const bQty = bUnlim ? Number.MAX_SAFE_INTEGER : getProductStockMetrics(b).availableStock;
        return aQty - bQty;
      });
    }

    return filtered;
  }, [products, inventoryFilter, inventorySearchQuery, inventorySort, getProductStockMetrics]);

  const handleQuickAdjustStock = async (prod: ShopProduct, delta: number) => {
    if (!myShop || quickUpdatingStockId) return;
    const metrics = getProductStockMetrics(prod);
    const oldStock = metrics.stock;
    const minAllowedStock = metrics.reservedStock;
    const newStock = Math.max(minAllowedStock, oldStock + delta);
    if (delta < 0 && oldStock <= minAllowedStock) {
      showToast(
        `Cannot reduce below ${minAllowedStock} — ${minAllowedStock} reserved for pending orders.`
      );
      return;
    }
    if (newStock === oldStock) return;

    setQuickUpdatingStockId(prod.id);
    try {
      const res = await updateProductStockInSupabase({
        productId: prod.id,
        shopId: myShop.id,
        oldStock,
        newStock,
        reservedStock: metrics.reservedStock,
        note: delta > 0 ? `Quick +${delta} restock` : `Quick ${delta} stock reduction`,
      });
      if (!res.success) {
        showToast(res.error || 'Failed to update stock.');
        return;
      }
      setProducts((prev) =>
        prev.map((item) =>
          item.id === prod.id
            ? { ...item, stock: newStock, stock_units: newStock, unlimited_stock: false }
            : item
        )
      );
      const nextAvail = Math.max(0, newStock - metrics.reservedStock);
      showToast(
        `${prod.name}: ${nextAvail} Available${metrics.reservedStock > 0 ? ` (${metrics.reservedStock} Reserved)` : ''}`
      );
    } finally {
      setQuickUpdatingStockId(null);
    }
  };

  const handleConfirmRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myShop || !restockProduct || isSavingRestock) return;
    const addQty = parseInt(restockAddQty, 10);
    if (isNaN(addQty) || addQty <= 0) {
      setRestockError('Please enter a valid quantity to add (1 or more).');
      return;
    }
    const costNum = restockCostPrice.trim() ? parseFloat(restockCostPrice) : null;
    if (costNum !== null && (isNaN(costNum) || costNum < 0)) {
      setRestockError('Please enter a valid Cost Price or leave it empty.');
      return;
    }

    const metrics = getProductStockMetrics(restockProduct);
    const oldStock = metrics.stock;
    const newStock = oldStock + addQty;

    setRestockError(null);
    setIsSavingRestock(true);
    try {
      const res = await updateProductStockInSupabase({
        productId: restockProduct.id,
        shopId: myShop.id,
        oldStock,
        newStock,
        reservedStock: metrics.reservedStock,
        costPrice: costNum && costNum > 0 ? costNum : null,
        note:
          costNum && costNum > 0
            ? `Added +${addQty} units @ ₦${costNum.toLocaleString()}`
            : `Restocked +${addQty} units`,
      });
      if (!res.success) {
        setRestockError(res.error || 'Could not update stock.');
        return;
      }

      setProducts((prev) =>
        prev.map((item) =>
          item.id === restockProduct.id
            ? { ...item, stock: newStock, stock_units: newStock, unlimited_stock: false }
            : item
        )
      );
      showToast(`Stock Updated ✓ ${restockProduct.name}: ${oldStock} → ${newStock}`);
      setRestockProduct(null);
      setRestockAddQty('5');
      setRestockCostPrice('');
    } finally {
      setIsSavingRestock(false);
    }
  };

  const handleConfirmSellerCancelOrder = async () => {
    if (!cancelSellerOrderTarget || isCancellingSellerOrder) return;
    setIsCancellingSellerOrder(true);
    try {
      const sellerUserId =
        resolvedShopOwnerIdStr ||
        (user?.id ? String(user.id) : '') ||
        (currentUser?.id ? String(currentUser.id) : '');
      const res = await refundEscrow({
        orderId: String(cancelSellerOrderTarget.id),
        cancelledBy: 'seller',
        sellerId: sellerUserId || undefined,
        reason: 'Cancelled/rejected by seller before dispatch',
      });
      if (!res.success) {
        showToast(res.message);
        return;
      }
      showToast(res.message);
      setCancelSellerOrderTarget(null);
      await loadMyShop();
      await fetchSupabaseUserData();
      if (sellerUserId) {
        await fetchUserTransactionsFromSupabase(
          sellerUserId,
          user?.phoneNumber || currentUser?.phone,
          { force: true }
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not cancel order.');
    } finally {
      setIsCancellingSellerOrder(false);
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!myShop || !deleteConfirmProduct || isDeletingProduct) return;
    setIsDeletingProduct(true);
    try {
      const res = await deleteProductFromSupabase(deleteConfirmProduct.id, myShop.id);
      if (!res.success) {
        showToast(res.error || 'Could not delete product.');
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== deleteConfirmProduct.id));
      showToast(`Deleted "${deleteConfirmProduct.name}"`);
      setDeleteConfirmProduct(null);
    } finally {
      setIsDeletingProduct(false);
    }
  };

  // Handle Create Shop
  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShopName.trim()) {
      setCreateShopError('Please enter your shop name.');
      return;
    }
    if (!newShopAddress.trim()) {
      setCreateShopError('Please enter your shop or market location.');
      return;
    }

    setIsSubmittingShop(true);
    setCreateShopError(null);

    try {
      const targetUserId = await getResolvedUserId();
      const newShopPayload = {
        owner_id: targetUserId,
        name: newShopName.trim(),
        market: newShopAddress.trim(),
        phone: newShopPhone.trim(),
        description: newShopDesc.trim() || newShopCategory,
        status: 'pending',
        is_approved: false,
        isOpen: true,
        shop_open_state: 'open',
      };

      // Insert into Supabase: supabase.from('shops').insert({ owner_id: currentUser.id, name: formName, ... })
      const { data, error } = await supabase
        .from('shops')
        .insert(newShopPayload)
        .select()
        .single();

      if (error) {
        console.error('Shop insert error:', error);
        setCreateShopError(error.message || 'Could not create shop.');
        setIsSubmittingShop(false);
        return;
      }

      setIsSubmittingShop(false);
      setIsCreatingShop(false);
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });

      // Refresh My Shop from Supabase
      await loadMyShop();
    } catch (err: any) {
      console.log('Error creating shop:', err);
      setCreateShopError(err?.message || 'Failed to create shop. Please try again.');
      setIsSubmittingShop(false);
    }
  };

  // Advance Naznet Transport delivery status (Seller Preparing -> Ready for Pickup -> Rider Picked Up -> On The Way -> Delivered)
  const handleAdvanceDeliveryStage = async (
    order: ShopOrder,
    nextStage: Exclude<DeliveryStage, 'pending_payment' | 'completed' | 'disputed'>,
    withRider?: boolean
  ) => {
    if (!myShop || updatingDeliveryOrderId) return;
    let riderPayload: { name: string; phone: string; trackingCode: string } | null = null;

    if (withRider) {
      const form = riderForms[order.id] || {
        name: '',
        phone: '',
        trackingCode: generateTrackingCode((order as any).order_number || order.id),
      };
      if (!form.name.trim() || !form.phone.trim()) {
        setSecretKeyFeedback({
          orderId: order.id,
          success: false,
          message: 'Enter Rider Name and Rider Phone before marking Rider Picked Up.',
        });
        return;
      }
      riderPayload = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        trackingCode: form.trackingCode.trim() || generateTrackingCode((order as any).order_number || order.id),
      };
    }

    setUpdatingDeliveryOrderId(order.id);
    setSecretKeyFeedback(null);
    try {
      const res = await updateOrderDeliveryStageInSupabase({
        orderId: order.id,
        nextStage,
        rider: riderPayload,
      });

      if (!res.success) {
        setSecretKeyFeedback({
          orderId: order.id,
          success: false,
          message: res.error || 'Could not update delivery status.',
        });
        return;
      }

      const targetUserId = resolvedOwnerId || (await getResolvedUserId()) || myShop.owner_id;
      const refreshedOrders = await fetchRawSellerOrderRowsFromSupabase(targetUserId, myShop.id);
      setOrders(refreshedOrders.filter((o: any) => isMarketEscrowOrderRow(o)));
      const label = getDeliveryStageLabel(nextStage);
      setSecretKeyFeedback({
        orderId: order.id,
        success: true,
        message: `Delivery status updated to "${label}" ✓`,
      });
      showToast(`Order updated: ${label} ✓`);
    } catch (err: any) {
      setSecretKeyFeedback({
        orderId: order.id,
        success: false,
        message: err?.message || 'Failed to update delivery status.',
      });
    } finally {
      setUpdatingDeliveryOrderId(null);
    }
  };

  // Verify secret key and execute 5-step ATOMIC escrow release to Shop Wallet
  const handleVerifySecretKey = async (orderId: string) => {
    if (!myShop || claimingOrderId) return;
    const targetOrderObj = orders.find((o) => String(o.id) === String(orderId));
    if (targetOrderObj && isOrderSelfPurchase(targetOrderObj)) {
      setSecretKeyFeedback({
        orderId,
        success: false,
        message: 'Self Order - Cannot Claim. You cannot claim funds on your own order.',
      });
      return;
    }
    const key = secretKeys[orderId]?.trim() || '';
    if (!key) {
      setSecretKeyFeedback({
        orderId,
        success: false,
        message: 'Please enter the 6-digit Secret Key given by the customer.',
      });
      return;
    }

    setClaimingOrderId(orderId);
    setSecretKeyFeedback(null);

    try {
      const targetUserId = resolvedOwnerId || (await getResolvedUserId()) || myShop.owner_id;
      const enteredBy = user?.fullName || currentUser?.name || myShop.name || targetUserId;

      const claimRes = await claimEscrowOrderAtomic({
        orderId,
        secretKeyInput: key,
        shopId: myShop.id,
        ownerId: myShop.owner_id || targetUserId,
        enteredBy,
      });

      if (!claimRes.success) {
        setSecretKeyFeedback({
          orderId,
          success: false,
          message: claimRes.message,
        });
        // If already claimed, refresh orders/balance so UI reflects latest DB state
        if (claimRes.alreadyClaimed) {
          const [refreshedSnap, refreshedOrders] = await Promise.all([
            fetchShopAvailableBalanceFromPocketBase({
              shopId: myShop.id,
              ownerId: myShop.owner_id || targetUserId,
              shopName: myShop.name,
            }),
            fetchRawSellerOrderRowsFromSupabase(targetUserId, myShop.id),
          ]);
          setShopBalanceSnapshot(refreshedSnap);
          setOrders(refreshedOrders.filter((o: any) => isMarketEscrowOrderRow(o)));
        }
        return;
      }

      // Immediately re-select authoritative balance, orders, synced invoices & updated product stock from Supabase
      const [freshSnap, refreshedOrders, freshShopRes, refreshedInvRes, refreshedProdsRes] =
        await Promise.all([
          fetchShopAvailableBalanceFromPocketBase({
            shopId: myShop.id,
            ownerId: myShop.owner_id || targetUserId,
            shopName: myShop.name,
          }),
          fetchRawSellerOrderRowsFromSupabase(targetUserId, myShop.id, 20),
          supabase.from('shops').select(MERCHANT_SHOP_COLUMNS).eq('id', myShop.id).maybeSingle(),
          fetchInvoicesForShopFromSupabase(myShop.id, myShop.owner_id || targetUserId),
          supabase
            .from('products')
            .select(MERCHANT_PRODUCT_LIST_COLUMNS)
            .eq('shop_id', myShop.id)
            .order('created_at', { ascending: false })
            .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1),
        ]);

      setShopBalanceSnapshot(freshSnap);
      if (freshShopRes.data) {
        setMyShop(freshShopRes.data);
      }
      if (Array.isArray(refreshedProdsRes.data)) {
        const mappedProds = refreshedProdsRes.data.map((p) => mergeProductWithSupplement(p));
        setProducts(mappedProds);
        setProductsOffset(mappedProds.length);
        setHasMoreProducts(mappedProds.length === MERCHANT_PRODUCTS_PAGE_SIZE);
        invalidateCachePrefix(`merchant_products_${myShop.id}`);
      }
      setOrders(refreshedOrders.filter((o: any) => isMarketEscrowOrderRow(o)));
      setShopInvoices(refreshedInvRes.invoices);
      setSecretKeys((prev) => ({ ...prev, [orderId]: '' }));

      if (targetUserId) {
        await fetchUserTransactionsFromSupabase(targetUserId, user?.phoneNumber);
      }

      setSecretKeyFeedback({
        orderId,
        success: true,
        message: claimRes.message,
      });
      showToast(claimRes.message);
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
    } catch (err: any) {
      setSecretKeyFeedback({
        orderId,
        success: false,
        message: err?.message || 'Escrow claim failed. Please try again.',
      });
    } finally {
      setClaimingOrderId(null);
    }
  };

  // Handle Withdraw Shop Balance to Main Wallet (ATOMIC IN SUPABASE - ZERO LOCALSTORAGE)
  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myShop || isSubmittingWithdraw) return;

    const amount = parseFloat(withdrawAmount) || 0;
    const available = parseFloat(String(shopAvailable)) || 0;

    if (!amount || amount <= 0) {
      setWithdrawFeedback('Please enter a valid withdrawal amount.');
      return;
    }
    if (amount > available) {
      setWithdrawFeedback('Insufficient shop balance');
      return;
    }

    if (user?.isFrozen) {
      setWithdrawFeedback('Account Frozen: Your account has been frozen by Admin.');
      navigateTo('frozen');
      return;
    }

    setIsSubmittingWithdraw(true);
    setWithdrawFeedback(null);

    try {
      const targetUserId = await getResolvedUserId();
      const userPhone = currentUser.phone || user.phoneNumber || '';

      const freezeCheck = await fetchUserFreezeStatusFromSupabase(targetUserId);
      if (freezeCheck.isFrozen) {
        setWithdrawFeedback(`Account Frozen: ${freezeCheck.frozenReason || 'Contact Support.'}`);
        setIsSubmittingWithdraw(false);
        if (fetchSupabaseUserData) {
          await fetchSupabaseUserData();
        }
        navigateTo('frozen');
        return;
      }

      const res = await withdrawShopToMainWalletAtomic({
        shopId: myShop.id,
        shopName: myShop.name,
        ownerId: myShop.owner_id || targetUserId,
        ownerPhone: userPhone,
        amount,
      });

      if (!res.success) {
        setWithdrawFeedback(res.error || 'Withdrawal failed. Please try again.');
        setIsSubmittingWithdraw(false);
        if (String(res.error || '').toLowerCase().includes('frozen')) {
          if (fetchSupabaseUserData) {
            await fetchSupabaseUserData();
          }
          navigateTo('frozen');
        }
        return;
      }

      // Immediately re-fetch Shop balance, User profile/Main Wallet balance, and Transactions from Supabase
      const [freshSnap] = await Promise.all([
        fetchShopAvailableBalanceFromPocketBase({
          shopId: myShop.id,
          ownerId: myShop.owner_id || targetUserId,
          shopName: myShop.name,
        }),
        fetchSupabaseUserData ? fetchSupabaseUserData() : Promise.resolve(),
        fetchUserTransactionsFromSupabase
          ? fetchUserTransactionsFromSupabase(targetUserId, userPhone)
          : Promise.resolve([]),
      ]);
      setShopBalanceSnapshot(freshSnap);

      if (typeof window !== 'undefined') {
        (window as any).appState = (window as any).appState || {};
        (window as any).appState.merchantData = (window as any).appState.merchantData || {};
        (window as any).appState.merchantData.availableBalance = res.newShopBalance ?? 0;
        (window as any).appState.merchantData.pendingBalance = shopPending;
      }

      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
      window.dispatchEvent(new CustomEvent('naznet_wallet_updated'));

      setIsWithdrawOpen(false);
      setWithdrawAmount('');
      setWithdrawFeedback(null);
      showToast(`₦${amount.toLocaleString()} moved to your main wallet!`);
      confetti({ particleCount: 75, spread: 60, origin: { y: 0.6 } });
    } catch (err: any) {
      console.log('Error processing withdrawal:', err);
      setWithdrawFeedback(err?.message || 'Failed to complete withdrawal.');
    } finally {
      setIsSubmittingWithdraw(false);
    }
  };

  const handleCopyStoreUrl = () => {
    if (!myShop) return;
    const url = `naznet.com/store/${myShop.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    navigator.clipboard.writeText(url);
    setCopiedStoreLink(true);
    setTimeout(() => setCopiedStoreLink(false), 2000);
  };

  // -------------------------------------------------------------
  // RENDER: Loading State
  // -------------------------------------------------------------
  if (isLoading) {
    return (
      <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800 items-center justify-center p-6">
        <PhoneStatusBar />
        <Loader2 className="w-8 h-8 text-[#AF2EBF] animate-spin mb-3" />
        <p className="text-xs font-bold text-slate-600">Loading your store...</p>
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER: EMPTY STATE - User has NO shop yet
  // -------------------------------------------------------------
  if (!myShop) {
    if (isCreatingShop) {
      // Create Shop Form (EMPTY, clean state)
      return (
        <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
          <PhoneStatusBar />

          {/* Header */}
          <div className="bg-gradient-to-r from-[#AF2EBF] to-[#791ea8] text-white px-4 py-3.5 flex items-center justify-between shrink-0 shadow-md">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCreatingShop(false)}
                className="p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h1 className="text-sm font-black text-white">Create My Shop</h1>
            </div>
            <span className="text-[10px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full text-purple-100">
              Naznet Market
            </span>
          </div>

          {/* Form */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-3.5 text-xs">
              <div>
                <h3 className="text-sm font-black text-slate-900">Store Information</h3>
                <p className="text-[11px] text-slate-500">Provide details for your new store</p>
              </div>

              {createShopError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{createShopError}</span>
                </div>
              )}

              <form onSubmit={handleCreateShop} className="space-y-3">
                {/* Shop Name */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Shop Name <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Store className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="e.g. Bello Electronics & Gadgets"
                      value={newShopName}
                      onChange={(e) => setNewShopName(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                    />
                  </div>
                </div>

                {/* Market / Shop Location */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Market / Shop Location <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <textarea
                      rows={2}
                      placeholder="e.g. Wuse Market Abuja, Block C Shop 14"
                      value={newShopAddress}
                      onChange={(e) => setNewShopAddress(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                    />
                  </div>
                </div>

                {/* Phone */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Contact Phone Number <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      placeholder="080XXXXXXXX"
                      value={newShopPhone}
                      onChange={(e) => setNewShopPhone(e.target.value)}
                      required
                      className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                    />
                  </div>
                </div>

                {/* Category */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Business Category <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={newShopCategory}
                    onChange={(e) => setNewShopCategory(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  >
                    {NAZNET_MARKET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Shop Description <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Short description of items you sell"
                    value={newShopDesc}
                    onChange={(e) => setNewShopDesc(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                  />
                </div>

                {/* Submit button */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isSubmittingShop}
                    className="w-full h-[48px] bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold rounded-2xl shadow-md shadow-purple-900/20 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70 active:scale-[0.99]"
                  >
                    {isSubmittingShop ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Creating Store...</span>
                      </>
                    ) : (
                      <>
                        <Store className="w-4 h-4" />
                        <span>Launch My Shop</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
          <BottomNav />
        </div>
      );
    }

    // Clean EMPTY STATE view: "You don't have a shop yet" + Big button "Create My Shop"
    return (
      <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
        <PhoneStatusBar />

        {/* Top Header */}
        <div className="bg-gradient-to-r from-[#AF2EBF] to-[#791ea8] text-white px-4 py-3.5 shrink-0 shadow-md flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-sm font-black text-white">My Shop</h1>
          </div>
          <span className="text-[10px] font-bold bg-white/20 px-2.5 py-0.5 rounded-full text-purple-100">
            Naznet Market
          </span>
        </div>

        {/* Empty State Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col items-center justify-center text-center">
          <div className="w-20 h-20 rounded-3xl bg-purple-100 text-[#AF2EBF] flex items-center justify-center mb-4 shadow-sm border border-purple-200">
            <Store className="w-10 h-10 stroke-[2.2px]" />
          </div>

          <h2 className="text-xl font-black text-slate-900 tracking-tight">
            You don't have a shop yet
          </h2>

          <p className="text-xs sm:text-sm text-slate-600 font-medium max-w-xs mt-1.5 leading-relaxed">
            Open your Naznet Market store today to sell products with 100% escrow protection and instant payouts.
          </p>

          {/* Benefits */}
          <div className="w-full max-w-xs mt-5 bg-white border border-slate-200/80 rounded-2xl p-4 text-left space-y-2.5 shadow-xs">
            <div className="flex items-start gap-2.5 text-xs text-slate-700">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span><strong>100% Escrow Secured:</strong> Customer funds are held safely until delivery.</span>
            </div>
            <div className="flex items-start gap-2.5 text-xs text-slate-700">
              <KeyRound className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
              <span><strong>Secret Key Protection:</strong> Claim instant payments upon customer pickup.</span>
            </div>
            <div className="flex items-start gap-2.5 text-xs text-slate-700">
              <Wallet className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span><strong>Instant Withdrawals:</strong> Withdraw earnings directly to your main wallet.</span>
            </div>
          </div>

          {/* Big "Create My Shop" button */}
          <div className="w-full max-w-xs space-y-2.5 mt-6">
            <button
              type="button"
              onClick={() => setIsCreatingShop(true)}
              className="w-full py-3.5 px-4 bg-gradient-to-r from-[#AF2EBF] to-purple-700 hover:from-[#9c23aa] hover:to-purple-800 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-md shadow-purple-600/20 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Store className="w-4 h-4" />
              <span>Create My Shop</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="w-full py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl transition cursor-pointer"
            >
              Back to Home
            </button>
          </div>
        </div>

        <BottomNav />
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER: Pending Merchant Shop View (Waiting for Admin Approval)
  // -------------------------------------------------------------
  const isShopPending =
    myShop.status === 'pending' ||
    myShop.is_approved === false ||
    String(user?.role || '').toLowerCase() === 'merchant_pending';

  const shopCategory: BusinessCategoryLabel = resolveShopBusinessCategory(myShop, user?.businessCategory);
  const shopTheme = getBusinessCategoryTheme(shopCategory);
  const shopRcNumber = resolveShopCacRcNumber(myShop, user?.cacRcNumber);
  const shopRcDisplay = formatRcNumberDisplay(shopRcNumber);
  const ShopCategoryIcon =
    shopCategory === 'Company'
      ? Building2
      : shopCategory === 'Factory'
      ? Factory
      : shopCategory === 'Farm'
      ? Sprout
      : Store;

  const openOwnBusinessProfile = () => {
    const targetCategory = normalizeBusinessCategory(editBusinessCategory || shopCategory);
    const targetRc = (editCacRcNumber || shopRcNumber || '').trim() || null;
    setSingleShopTarget({
      shopId: myShop.id,
      shopName: myShop.name,
      ownerId: myShop.owner_id,
      ownerName: editOwnerName || myShop.owner_name || currentUser.name,
      ownerPhotoUrl: editOwnerPhotoUrl || myShop.owner_photo_url || null,
      logoUrl: editLogoUrl || myShop.logo_url || null,
      cacCertificateUrl: editCacUrl || myShop.cac_certificate_url || null,
      cacVerified: Boolean(myShop.cac_verified),
      cacRcNumber: targetRc,
      businessCategory: targetCategory,
      stallNumber: editStallNumber || myShop.stall_number || null,
      marketName: editMarketName || myShop.market_name || myShop.market || null,
      state: editState || myShop.state || null,
      sellingLocation:
        editSellingLocation ||
        resolveShopSellingLocation(myShop, editState || myShop.state || null) ||
        null,
      phone: editPhone || myShop.phone || null,
      description: editDesc || myShop.description || null,
      isVerified: !isShopPending,
      createdAt: myShop.created_at,
      returnTo: 'merchant_dashboard',
    });
    navigateTo(getProfileScreenForCategory(targetCategory));
  };

  if (isShopPending) {
    return (
      <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
        <PhoneStatusBar />

        {/* Top Header */}
        <div className={`${shopTheme.dashboardHeaderGradient} text-white px-4 py-3.5 shrink-0 shadow-md flex items-center justify-between`}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className="p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-sm font-black text-white flex items-center gap-1.5">
              <ShopCategoryIcon className="w-4 h-4" />
              <span>{shopTheme.navLabel}</span>
            </h1>
          </div>
          <span className="text-[10px] font-bold bg-amber-400 text-amber-950 px-2.5 py-0.5 rounded-full">
            Pending Approval
          </span>
        </div>

        {/* Pending Screen Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col items-center justify-center text-center">
          <div className="w-20 h-20 rounded-3xl bg-amber-100 text-amber-600 flex items-center justify-center mb-4 shadow-sm border border-amber-200">
            <Clock className="w-10 h-10 stroke-[2.2px]" />
          </div>

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200 mb-2">
            <Clock className="w-3.5 h-3.5" />
            <span>Waiting for Admin Approval</span>
          </span>

          <h2 className="text-xl font-black text-slate-900 tracking-tight">
            Waiting for Admin Approval
          </h2>

          <p className="text-xs sm:text-sm text-slate-600 font-medium max-w-xs mt-2 leading-relaxed">
            Your {shopTheme.shortNoun.toLowerCase()} <strong>{myShop.name}</strong> is waiting for Admin Approval. You will be notified in 24 hours. You cannot add products yet.
          </p>

          <div className="w-full max-w-xs mt-5 bg-white border border-slate-200 rounded-2xl p-4 text-left space-y-2 text-xs shadow-xs">
            <div className="flex justify-between items-center text-slate-500 text-[11px]">
              <span>Business Type:</span>
              <span className={`font-black text-[10px] px-2 py-0.5 rounded-full ${shopTheme.badgePillClass}`}>
                {shopCategory}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-500 text-[11px]">
              <span>{shopTheme.shortNoun} Name:</span>
              <span className="font-bold text-slate-900">{myShop.name}</span>
            </div>
            {shopRcDisplay && (
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>CAC RC Number:</span>
                <span className="font-black text-slate-900">{shopRcDisplay}</span>
              </div>
            )}
            <div className="flex justify-between items-center text-slate-500 text-[11px]">
              <span>Location:</span>
              <span className="font-bold text-slate-900">{myShop.market || myShop.address || 'Pending review'}</span>
            </div>
            <div className="flex justify-between items-center text-slate-500 text-[11px]">
              <span>Status:</span>
              <span className="font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                Pending Approval
              </span>
            </div>
          </div>

          {/* Blocked Add Product button */}
          <div className="w-full max-w-xs mt-4 space-y-2.5">
            <button
              type="button"
              onClick={openOwnBusinessProfile}
              className={`w-full py-3 px-4 ${shopTheme.topContainerGradient} text-white font-black text-xs rounded-2xl transition cursor-pointer shadow-md flex items-center justify-center gap-1.5`}
            >
              <ShopCategoryIcon className="w-4 h-4" />
              <span>Preview {shopTheme.navLabel} Page &gt;</span>
            </button>

            <button
              disabled
              className="w-full py-3 px-4 bg-slate-200 text-slate-500 font-bold text-xs rounded-2xl cursor-not-allowed flex items-center justify-center gap-2 border border-slate-300"
              title="Wait for approval before adding products"
            >
              <Plus className="w-4 h-4" />
              <span>Wait for approval</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('market')}
              className="w-full py-3 px-4 bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold text-xs rounded-2xl transition cursor-pointer shadow-md shadow-purple-900/20"
            >
              Go to Market
            </button>
          </div>
        </div>

        <BottomNav />
      </div>
    );
  }

  // -------------------------------------------------------------
  // RENDER: Active Merchant Store Dashboard (Strictly Isolated)
  // -------------------------------------------------------------
  const displayedOrders =
    orderFilter === 'pending'
      ? pendingOrders
      : orderFilter === 'completed'
      ? completedOrders
      : orderFilter === 'cancelled'
      ? cancelledOrders
      : orders;

  const storeSlug = myShop.name.toLowerCase().replace(/[^a-z0-9]/g, '');

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800 relative">
      <PhoneStatusBar />

      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-[#AF2EBF] to-purple-800 text-white px-4 py-2.5 rounded-2xl shadow-xl text-xs font-black flex items-center gap-2 animate-in fade-in slide-in-from-top-2 border border-purple-400/30">
          <Sparkles className="w-4 h-4 shrink-0 text-amber-300" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      {(() => {
        const shopOpenMeta = getShopClosedMeta(myShop);
        const shopIsCurrentlyOpen = shopOpenMeta.isOpen;
        return (
          <div className={`${shopTheme.dashboardHeaderGradient} text-white px-4 py-3 shrink-0 shadow-md`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => navigateTo('market')}
                  className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer shrink-0"
                  title="Back to Market"
                >
                  <ShopCategoryIcon className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h1 className="text-sm font-black text-white truncate">
                      {myShop.name}
                    </h1>
                    <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-white font-black text-[8px] uppercase shrink-0">
                      {shopTheme.typeBadgeText}
                    </span>
                    {shopIsCurrentlyOpen ? (
                      <span className="px-1.5 py-0.5 rounded-full bg-emerald-400 text-emerald-950 font-black text-[8px] uppercase shrink-0">
                        ACTIVE
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white font-black text-[8px] uppercase shrink-0 shadow-xs">
                        CLOSED
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-white/85 truncate flex items-center gap-1.5 mt-0.5">
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span className="truncate">{myShop.address || myShop.market || 'Business Location'}</span>
                    {shopRcDisplay && (
                      <span className="px-1.5 py-0.2 rounded bg-black/25 text-white font-black text-[9px] shrink-0">
                        {shopRcDisplay}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={openOwnBusinessProfile}
                className="px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 border border-white/30 text-white font-black text-[10px] shrink-0 cursor-pointer transition"
              >
                View {shopTheme.shortNoun} &gt;
              </button>
            </div>

            {/* Shop Open / Close (Lock Shop) Big Toggle Button */}
            <div className="mt-2.5">
              <button
                type="button"
                disabled={isTogglingShopStatus}
                onClick={() => {
                  setCloseShopReason(shopOpenMeta.closedReason || '');
                  setShopStatusConfirmAction(shopIsCurrentlyOpen ? 'close' : 'open');
                }}
                className={`w-full py-2 px-3 rounded-xl font-black text-[11px] flex items-center justify-between gap-2 transition cursor-pointer shadow-sm border disabled:opacity-60 ${
                  shopIsCurrentlyOpen
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white border-emerald-300/60'
                    : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-300/60'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  {shopIsCurrentlyOpen ? (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {isTogglingShopStatus
                      ? 'Updating Shop Status...'
                      : shopIsCurrentlyOpen
                      ? 'Shop is OPEN — Tap to Close / Lock Shop'
                      : 'Shop is CLOSED — Tap to Open Shop'}
                  </span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase shrink-0 ${
                    shopIsCurrentlyOpen
                      ? 'bg-emerald-950/35 text-emerald-100'
                      : 'bg-rose-950/40 text-rose-100'
                  }`}
                >
                  {shopIsCurrentlyOpen ? 'OPEN' : 'LOCKED'}
                </span>
              </button>
            </div>

            {/* Store Link bar */}
            <div className="mt-2 pt-2 border-t border-white/20 flex items-center justify-between text-[11px]">
              <span className="text-white/80 truncate font-mono text-[10px]">
                {shopTheme.shortNoun}: <strong className="text-white">/store/{storeSlug}</strong>
              </span>
              <button
                type="button"
                onClick={handleCopyStoreUrl}
                className="flex items-center gap-1 text-[10px] font-bold bg-white/15 px-2 py-0.5 rounded-md hover:bg-white/25 transition cursor-pointer"
              >
                {copiedStoreLink ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedStoreLink ? 'Copied' : `Share ${shopTheme.shortNoun}`}</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {!isShopOpen(myShop) && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl px-3.5 py-2.5 flex items-start gap-2.5 text-rose-900 shadow-xs">
            <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-[11px] leading-snug">
              <p className="font-black text-rose-800">
                Shop is Currently Closed / Locked to Buyers
                {myShop.closedReason ? ` (${myShop.closedReason})` : ''}
              </p>
              <p className="text-rose-700 mt-0.5">
                Your products are hidden from Naznet Market. You still have full access to Pending Orders, Claim Funds, Products, and your Wallet.
              </p>
            </div>
          </div>
        )}

        {/* My Shop QR Code Compact Single-Row Bar (max-h-[70px]) */}
        <div className="max-h-[70px] bg-white border border-[#4F2EBF]/25 rounded-2xl px-3 py-2 shadow-xs flex items-center justify-between gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#4F2EBF]/10 border border-[#4F2EBF]/25 flex items-center justify-center text-[#4F2EBF] shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-xs font-black text-slate-900 leading-tight truncate">
              My Shop QR Code
            </h3>
            <p className="text-[10px] text-slate-500 leading-tight truncate">
              Print &amp; paste at shop front...
            </p>
          </div>
          <button
            type="button"
            disabled={isGeneratingShopQr}
            onClick={async () => {
              if (!myShop?.id || isGeneratingShopQr) return;
              setIsGeneratingShopQr(true);
              try {
                await saveShopQrCodeToPocketBase(myShop.id);
                setIsShopQrModalOpen(true);
              } finally {
                setIsGeneratingShopQr(false);
              }
            }}
            className="px-2.5 py-1.5 rounded-xl bg-[#4F2EBF] hover:bg-[#4124a3] disabled:opacity-60 text-white text-[10.5px] font-black flex items-center gap-1 shadow-xs shrink-0 whitespace-nowrap cursor-pointer transition"
          >
            {isGeneratingShopQr ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <QrCode className="w-3.5 h-3.5" />
            )}
            <span>Generate QR</span>
          </button>
        </div>

        {/* Balance Card */}
        <div className="bg-gradient-to-br from-slate-900 to-purple-950 text-white rounded-3xl p-4 shadow-lg border border-purple-900/30">
          <div className="flex items-center justify-between pb-3 border-b border-white/10">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300 block">
                Shop Available Balance
              </span>
              <span className="text-2xl font-black tracking-tight text-white">
                {shopAvailableFormatted}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsWithdrawOpen(true)}
              disabled={shopAvailable <= 0}
              className="px-3.5 py-2 bg-[#AF2EBF] hover:bg-[#9722a5] text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-md shadow-purple-950 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{shopAvailable <= 0 ? 'No funds' : 'Withdraw'}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 text-center">
            <div className="bg-white/5 rounded-xl p-2 border border-white/5">
              <span className="text-[10px] text-purple-300 block">Pending Escrow</span>
              <span className="text-xs font-bold text-amber-300">
                {shopPendingFormatted}
              </span>
            </div>
            <div className="bg-white/5 rounded-xl p-2 border border-white/5">
              <span className="text-[10px] text-purple-300 block">My Orders</span>
              <span className="text-xs font-bold text-white">{validOrders.length}</span>
            </div>
            <div className="bg-white/5 rounded-xl p-2 border border-white/5">
              <span className="text-[10px] text-purple-300 block">My Sales</span>
              <span className="text-xs font-bold text-emerald-400">
                ₦{mySalesTotal.toLocaleString('en-NG')}
              </span>
            </div>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center bg-slate-200/80 p-1 rounded-2xl gap-1 text-[11px] font-bold overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`flex-1 py-2 px-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'orders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Orders</span>
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-purple-100 text-[#AF2EBF]">
              {validOrders.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('products')}
            className={`flex-1 py-2 px-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'products' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Products</span>
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-purple-100 text-[#AF2EBF]">
              {products.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('riders')}
            className={`flex-1 py-2 px-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              activeTab === 'riders' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Riders</span>
            <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-purple-100 text-[#AF2EBF]">
              {shopRiders.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('wallet')}
            className={`flex-1 py-2 px-1.5 rounded-xl transition cursor-pointer whitespace-nowrap ${
              activeTab === 'wallet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Wallet
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`flex-1 py-2 px-1.5 rounded-xl transition cursor-pointer whitespace-nowrap ${
              activeTab === 'settings' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Settings
          </button>
        </div>

        {/* ----------------- TAB 1: ORDERS ----------------- */}
        {activeTab === 'orders' && (
          <div className="space-y-2">
            {/* Orders Filter */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {(['pending', 'completed', 'cancelled', 'all', 'invoices'] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setOrderFilter(filter)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition capitalize cursor-pointer flex items-center gap-1 ${
                    orderFilter === filter
                      ? 'bg-[#AF2EBF] text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  <span>{filter}</span>
                  {filter === 'cancelled' && cancelledOrders.length > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                        orderFilter === 'cancelled'
                          ? 'bg-white/25 text-white'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {cancelledOrders.length}
                    </span>
                  )}
                  {filter === 'invoices' && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                        orderFilter === 'invoices'
                          ? 'bg-white/25 text-white'
                          : 'bg-purple-100 text-[#AF2EBF]'
                      }`}
                    >
                      {shopInvoices.length}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {orderFilter === 'invoices' ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Shop Invoices ({shopInvoices.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewInvoiceTarget(null);
                      setIsInvoiceModalOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Invoice</span>
                  </button>
                </div>

                {shopInvoices.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-2">
                    <FileText className="w-10 h-10 text-slate-300 mx-auto" />
                    <h4 className="text-xs font-bold text-slate-700">No invoices created yet</h4>
                    <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                      Create an invoice for a customer or share bills on WhatsApp with Escrow protection.
                    </p>
                  </div>
                ) : (
                  shopInvoices.map((inv) => {
                    const isSelfInv = isInvoiceSelfPurchase(inv);
                    const isCancelledInv =
                      !isSelfInv &&
                      (isCancelledOrderStatus(inv.status, inv.escrow_status) ||
                        orders.some((o) => {
                          const oInv = String((o as any).invoice_number || '').trim().toUpperCase();
                          const oNum = String((o as any).order_number || '').trim().toUpperCase();
                          const targetU = String(inv.invoice_number || '').trim().toUpperCase();
                          const stripped = targetU.replace(/^INV-/i, '');
                          const matched =
                            String(o.id) === String(inv.id) ||
                            (oInv && (oInv === targetU || oInv === `INV-${stripped}`)) ||
                            (oNum && (oNum === targetU || oNum === stripped));
                          return matched && isCancelledOrderStatus(o.status, o.escrow_status);
                        }));
                    const isCompletedInv =
                      !isSelfInv &&
                      !isCancelledInv &&
                      (inv.escrow_claimed === true ||
                        inv.escrow_status === 'released' ||
                        inv.status === 'completed' ||
                        inv.status === 'paid');
                    const isDraftInv = !isSelfInv && !isCancelledInv && inv.status === 'draft';
                    const isPendingEscrowInv =
                      !isSelfInv &&
                      !isCancelledInv &&
                      !isCompletedInv &&
                      !isDraftInv &&
                      (inv.status === 'pending_escrow' ||
                        (inv.escrow_status === 'pending' && Boolean(inv.escrow_code)));
                    const isOldUnpaidInv =
                      !isSelfInv &&
                      !isCancelledInv &&
                      !isCompletedInv &&
                      !isDraftInv &&
                      !isPendingEscrowInv;
                    // NEVER pass includeEscrowCode=true for seller
                    const waUrl = buildInvoiceWhatsAppUrl(
                      isCancelledInv
                        ? { ...inv, status: 'CANCELLED', escrow_status: 'refunded', escrow_code: null }
                        : inv,
                      myShop.phone,
                      false
                    );

                    return (
                      <div
                        key={inv.id}
                        className={`bg-white border rounded-2xl p-3.5 space-y-2 shadow-xs text-xs ${
                          isSelfInv || isCancelledInv ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-black text-[11px] text-[#AF2EBF]">
                                {inv.invoice_number}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                  isSelfInv
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : isCancelledInv
                                    ? 'bg-rose-600 text-white border border-rose-700'
                                    : isDraftInv
                                    ? 'bg-slate-200 text-slate-700'
                                    : isCompletedInv
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : isPendingEscrowInv
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {isSelfInv
                                  ? 'CANCELLED - Self Order'
                                  : isCancelledInv
                                  ? 'CANCELLED - REFUNDED'
                                  : isDraftInv
                                  ? 'Draft'
                                  : isCompletedInv
                                  ? 'COMPLETED ✓'
                                  : isPendingEscrowInv
                                  ? 'PENDING ESCROW'
                                  : 'UNPAID'}
                              </span>
                            </div>
                            <p className="font-bold text-slate-900 mt-0.5">
                              {inv.buyer_name} ({inv.buyer_phone})
                            </p>
                            <p className="text-[10px] text-slate-500">
                              {inv.items.length} {inv.items.length === 1 ? 'item' : 'items'} •{' '}
                              {(() => {
                                const invOpt = normalizeDeliveryOption(
                                  inv.deliveryOption ?? inv.delivery_type,
                                  inv.delivery_fee
                                );
                                if (invOpt === 'pickup') return 'Pickup Yourself (FREE)';
                                if (invOpt === 'shop_rider') return "Shop's Rider (₦0)";
                                return `Naznet Delivery (₦${inv.delivery_fee.toLocaleString('en-NG')})`;
                              })()}{' '}
                              • {isCancelledInv ? 'Refunded to Buyer' : 'Escrow Protected'}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span
                              className={`font-black block ${
                                isSelfInv || isCancelledInv ? 'text-slate-400 line-through' : 'text-slate-900'
                              }`}
                            >
                              ₦{inv.grand_total.toLocaleString('en-NG')}
                            </span>
                            <span
                              className={`text-[10px] font-bold ${
                                isSelfInv || isCancelledInv
                                  ? 'text-rose-600'
                                  : isCompletedInv
                                  ? 'text-emerald-600'
                                  : isPendingEscrowInv
                                  ? 'text-amber-600'
                                  : 'text-rose-600'
                              }`}
                            >
                              {isSelfInv
                                ? 'Excluded from Sales'
                                : isCancelledInv
                                ? 'Refunded to Buyer'
                                : isCompletedInv
                                ? 'COMPLETED ✓'
                                : isPendingEscrowInv
                                ? 'Escrow Held 🛡️'
                                : `Bal: ₦${inv.balance_due.toLocaleString('en-NG')}`}
                            </span>
                          </div>
                        </div>

                        {/* Private Seller-Only Breakdown (Discount & Deposit hidden from Buyer) */}
                        {!isSelfInv && (inv.discount > 0 || inv.amount_paid > 0) && (
                          <div className="px-2.5 py-1.5 rounded-xl bg-purple-50/70 border border-purple-100 text-[10px] flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-slate-600">
                            <span className="font-bold text-[#7C3AED] flex items-center gap-1">
                              <Lock className="w-2.5 h-2.5 shrink-0" />
                              <span>Private Breakdown:</span>
                            </span>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-semibold">
                              <span>Sub: ₦{Number(inv.subtotal || 0).toLocaleString('en-NG')}</span>
                              <span className="text-rose-600">
                                Disc: -₦{Number(inv.discount || 0).toLocaleString('en-NG')}
                              </span>
                              <span className="text-emerald-700">
                                Deposit: ₦{Number(inv.amount_paid || 0).toLocaleString('en-NG')}
                              </span>
                            </div>
                          </div>
                        )}

                        {isSelfInv && (
                          <div className="px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-[10.5px] font-bold text-rose-700 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1">
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>Self Order - Cannot Claim</span>
                            </span>
                            <span className="text-[9.5px] text-rose-600 font-semibold">
                              Excluded from My Sales
                            </span>
                          </div>
                        )}

                        {/* Clear Shop Earnings vs Naznet Delivery & Seller Charge Breakdown */}
                        {(() => {
                          const invOpt = normalizeDeliveryOption(
                            inv.deliveryOption ?? inv.delivery_type,
                            inv.delivery_fee
                          );
                          const invNaznetDelivery =
                            invOpt === 'naznet_delivery' ? safeAmount(inv.delivery_fee, 0) : 0;
                          const invBuyerFee = resolveRecordBuyerFee(inv);
                          const invShopEarnings = Math.max(
                            0,
                            safeAmount(inv.grand_total, 0) - invNaznetDelivery - invBuyerFee
                          );
                          const invSellerCalc = calculateSellerFee(invShopEarnings, chargeSettings);
                          const invStoredSellerFee = resolveRecordSellerFee(inv);
                          return (
                            <>
                              {!isSelfInv && !isCancelledInv && (
                                <div className="px-2.5 py-1.5 rounded-xl bg-emerald-50/80 border border-emerald-200/80 text-[10.5px] flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                                  <span className="font-black text-emerald-800">
                                    Shop Earnings: ₦{invShopEarnings.toLocaleString('en-NG')}
                                  </span>
                                  {invNaznetDelivery > 0 ? (
                                    <span className="font-bold text-[#7C3AED]">
                                      Delivery to Naznet: ₦{invNaznetDelivery.toLocaleString('en-NG')}
                                    </span>
                                  ) : (
                                    <span className="font-semibold text-slate-500">
                                      Total Paid: ₦{Number(inv.grand_total || 0).toLocaleString('en-NG')}
                                    </span>
                                  )}
                                </div>
                              )}

                              {isPendingEscrowInv && (
                                <div className="p-2.5 rounded-xl bg-amber-50/90 border border-amber-200 text-[10.5px] space-y-1">
                                  <div className="flex items-center justify-between text-slate-700 font-semibold">
                                    <span>Shop Earnings:</span>
                                    <span className="font-bold text-slate-900">
                                      ₦{invShopEarnings.toLocaleString('en-NG')}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between text-rose-700 font-semibold">
                                    <span>Naznet Charge (Seller):</span>
                                    <span className="font-bold">
                                      - ₦{invSellerCalc.sellerFee.toLocaleString('en-NG')}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between pt-1 border-t border-amber-200 font-black text-emerald-800">
                                    <span>You Will Receive:</span>
                                    <span>
                                      ₦{invSellerCalc.netSellerReceives.toLocaleString('en-NG')}
                                    </span>
                                  </div>
                                </div>
                              )}

                              {isCompletedInv && invStoredSellerFee > 0 && (
                                <div className="px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[10px] flex items-center justify-between text-slate-600 font-semibold">
                                  <span>Naznet Charge (Seller): -₦{invStoredSellerFee.toLocaleString('en-NG')}</span>
                                  <span className="font-black text-emerald-700">
                                    Received: ₦{Math.max(0, invShopEarnings - invStoredSellerFee).toLocaleString('en-NG')}
                                  </span>
                                </div>
                              )}
                            </>
                          );
                        })()}

                        {isCompletedInv && (
                          <div className="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" />
                              <span>Escrow funds released to Shop Wallet ✓</span>
                            </span>
                            {inv.escrow_claimed_at && (
                              <span className="font-mono text-[9px] text-emerald-600">
                                {new Date(inv.escrow_claimed_at).toLocaleDateString('en-NG')}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-100 flex-wrap">
                          <button
                            type="button"
                            onClick={async () => {
                              setPayExistingInvoiceTarget(null);
                              const freshDbInv =
                                (await fetchInvoiceByIdOrNumberFromSupabase({
                                  invoiceId: inv.id,
                                  invoiceNumber: inv.invoice_number,
                                })) || inv;
                              if (freshDbInv) {
                                setShopInvoices((prev) =>
                                  prev.map((row) =>
                                    row.id === freshDbInv.id ? { ...row, ...freshDbInv } : row
                                  )
                                );
                              }
                              setPreviewInvoiceTarget({
                                ...freshDbInv,
                                shop_name: freshDbInv.shop_name || myShop.name,
                                shop_phone: freshDbInv.shop_phone || myShop.phone,
                                shop_logo_url: freshDbInv.shop_logo_url || myShop.logo_url || null,
                                shop_location:
                                  freshDbInv.shop_location ||
                                  [myShop.stall_number, myShop.market_name || myShop.market, myShop.state]
                                    .filter(Boolean)
                                    .join(', '),
                              });
                              setIsInvoiceModalOpen(true);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-purple-100 hover:bg-purple-200 text-[#AF2EBF] font-bold text-[10.5px] cursor-pointer"
                          >
                            View / Print
                          </button>

                          {!isSelfInv && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10.5px] inline-flex items-center gap-1"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>WhatsApp</span>
                            </a>
                          )}

                          {isSelfInv && (
                            <button
                              type="button"
                              disabled
                              className="ml-auto px-3 py-1.5 rounded-lg bg-slate-200 text-slate-500 font-black text-[10px] flex items-center gap-1 cursor-not-allowed"
                            >
                              <Lock className="w-3 h-3" />
                              <span>Self Order - Cannot Claim</span>
                            </button>
                          )}

                          {isPendingEscrowInv && (
                            <button
                              type="button"
                              onClick={() => {
                                setEscrowCodeModalInvoice(inv);
                                setEscrowDigits(['', '', '', '', '', '']);
                                setInvoiceCodeError(null);
                                setTimeout(() => {
                                  escrowDigitRefs.current[0]?.focus();
                                }, 60);
                              }}
                              className="ml-auto px-3 py-1.5 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-black text-[10.5px] flex items-center gap-1 cursor-pointer shadow-xs"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Enter Escrow Code</span>
                            </button>
                          )}

                          {isOldUnpaidInv && (
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewInvoiceTarget(null);
                                setPayExistingInvoiceTarget(inv);
                                setIsInvoiceModalOpen(true);
                              }}
                              className="ml-auto px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[10px] flex items-center gap-1 cursor-pointer"
                            >
                              <Wallet className="w-3 h-3" />
                              <span>Old Invoice - Pay with Wallet</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : displayedOrders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-2">
                <Package className="w-10 h-10 text-slate-300 mx-auto" />
                <h4 className="text-xs font-bold text-slate-700">No orders in this category</h4>
                <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                  Customer orders placed for your shop will appear here for pickup verification.
                </p>
              </div>
            ) : (
              displayedOrders.map((order) => {
                const isSelfOrd = isOrderSelfPurchase(order);
                return (
                <div
                  key={order.id}
                  className={`bg-white border rounded-xl py-[10px] px-[12px] space-y-1 shadow-xs ${
                    isSelfOrd ? 'border-rose-200 bg-rose-50/40' : 'border-slate-200'
                  }`}
                >
                  {(() => {
                    const firstItem = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
                    const prodName = order.product_name || firstItem?.product_name || firstItem?.name || 'Store Product';
                    const buyerName = order.customer_name || firstItem?.buyer_name || 'Customer';
                    const buyerPhone = order.buyer_phone || order.customer_phone || firstItem?.buyer_phone || '';
                    const transportMeta = extractTransportMetaFromOrderRow(order);
                    const isDeliveryOrder = Boolean(transportMeta && transportMeta.delivery_option === 'delivery');
                    const deliveryStage: DeliveryStage =
                      transportMeta?.delivery_status || 'paid_escrow';
                    const isCancelled =
                      !isSelfOrd && isCancelledOrderStatus(order.status, order.escrow_status);
                    const isDisputed =
                      !isCancelled &&
                      (String(order.status || '').toLowerCase() === 'disputed' ||
                        deliveryStage === 'disputed');
                    const isDelivered =
                      !isSelfOrd &&
                      !isCancelled &&
                      !isDisputed &&
                      isClaimedOrDeliveredStatus(
                        order.status,
                        order.escrow_status,
                        order.escrow_claimed || order.is_claimed
                      );
                    const safeQty = safeQuantity(firstItem?.quantity ?? order.quantity, 1);
                    const safeDeliveryFee = resolveOrderDeliveryFee(order);
                    const safeOrderTotal = resolveOrderTotalPaid(order);
                    const grossShopEarnings = resolveOrderGrossShopEarnings(order);
                    const safeProductAmount = resolveOrderEscrowAmount(order);
                    const storedSellerFee = resolveRecordSellerFee(order);
                    const pendingSellerCharge = calculateSellerFee(grossShopEarnings, chargeSettings);
                    const isPaidOrder = deliveryStage !== 'pending_payment';
                    const riderForm = riderForms[order.id] || {
                      name: transportMeta?.rider?.name || '',
                      phone: transportMeta?.rider?.phone || '',
                      trackingCode:
                        transportMeta?.rider?.trackingCode ||
                        generateTrackingCode((order as any).order_number || order.id),
                    };
                    const autoConfirmBanner =
                      isDeliveryOrder && deliveryStage === 'delivered' && !isDelivered && !isDisputed && !isCancelled
                        ? formatAutoConfirmCountdown(transportMeta?.delivered_at)
                        : null;
                    const cancelledBadgeLabel =
                      String(order.status || '').toUpperCase() === 'CANCELLED_BY_SELLER'
                        ? 'CANCELLED_BY_SELLER'
                        : 'Cancelled & Refunded';
                    const ordOpt = normalizeDeliveryOption(
                      (order as any).deliveryOption ??
                        (order as any).delivery_option ??
                        (order as any).delivery_type ??
                        firstItem?.deliveryOption ??
                        firstItem?.delivery_option,
                      safeAmount(
                        (order as any).deliveryFee ??
                          (order as any).delivery_fee ??
                          firstItem?.deliveryFee ??
                          firstItem?.delivery_fee ??
                          transportMeta?.delivery_fee,
                        0
                      )
                    );

                    return (
                      <>
                        {/* Row 1: Order ID + Status Badge (Left) ... Shop Earnings (Right) */}
                        <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 leading-tight">
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[13px] font-mono font-bold text-[#AF2EBF] shrink-0">
                              Order #{String(order.id).slice(0, 8)}
                            </span>
                            {isCancelled ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight leading-none bg-rose-100 text-rose-700 border border-rose-200 truncate">
                                {cancelledBadgeLabel}
                              </span>
                            ) : isDeliveryOrder ? (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight leading-none border truncate ${
                                  isSelfOrd
                                    ? 'bg-rose-100 text-rose-700 border-rose-200'
                                    : getDeliveryStageLightBadgeClass(deliveryStage)
                                }`}
                              >
                                {isSelfOrd ? 'CANCELLED - Self' : getDeliveryStageLabel(deliveryStage)}
                              </span>
                            ) : (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight leading-none shrink-0 ${
                                  isSelfOrd
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : isDisputed
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : isDelivered
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                    : 'bg-amber-100 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {isSelfOrd
                                  ? 'Self Order'
                                  : isDisputed
                                  ? 'Disputed'
                                  : isDelivered
                                  ? 'Claimed'
                                  : 'PENDING ESCROW'}
                              </span>
                            )}
                          </div>
                          <span
                            className={`text-[13px] font-black ml-auto shrink-0 whitespace-nowrap tabular-nums ${
                              isSelfOrd || isCancelled ? 'text-slate-400 line-through' : 'text-emerald-700'
                            }`}
                          >
                            Shop Earnings: ₦{grossShopEarnings.toLocaleString('en-NG')}
                          </span>
                        </div>

                        {safeDeliveryFee > 0 && !isSelfOrd && (
                          <div className="flex items-center justify-end gap-2 text-[10.5px] leading-tight">
                            <span className="font-semibold text-[#7C3AED]">
                              Delivery to Naznet: ₦{safeDeliveryFee.toLocaleString('en-NG')}
                            </span>
                            <span className="text-slate-400">•</span>
                            <span className="text-slate-500 font-medium">
                              Total Paid: ₦{safeOrderTotal.toLocaleString('en-NG')}
                            </span>
                          </div>
                        )}

                        {isSelfOrd && (
                          <div className="text-right text-[10.5px] font-bold text-rose-600 leading-tight">
                            Excluded from Sales
                          </div>
                        )}

                        {/* Row 2: Buyer Name - Phone | Delivery/Pickup Badge */}
                        <div className="flex items-center justify-between gap-2 text-[12px] leading-tight">
                          <span className="text-slate-800 truncate min-w-0">
                            <span className="font-semibold text-slate-900">Buyer: {buyerName}</span>
                            {buyerPhone && <span className="text-slate-500"> - {buyerPhone}</span>}
                          </span>
                          {isDeliveryOrder || ordOpt === 'naznet_delivery' ? (
                            <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap leading-none">
                              <Truck className="w-2.5 h-2.5" />
                              <span>Naznet Delivery</span>
                            </span>
                          ) : ordOpt === 'shop_rider' ? (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap leading-none">
                              <Truck className="w-2.5 h-2.5" />
                              <span>Shop&apos;s Rider</span>
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0 whitespace-nowrap leading-none">
                              Pickup FREE
                            </span>
                          )}
                        </div>

                        {/* Row 3: Product x Qty - Amount (Single plain line, no box) */}
                        <div className="text-[12px] leading-tight font-semibold text-slate-900 truncate tabular-nums">
                          {prodName} x {safeQty} - ₦{grossShopEarnings.toLocaleString('en-NG')}
                          {Array.isArray(order.items) && order.items.length > 1 && (
                            <span className="text-[11px] text-purple-600 font-semibold ml-1">
                              (+{order.items.length - 1} more)
                            </span>
                          )}
                        </div>

                        {/* BUYER DELIVERY ADDRESS (ONLY SHOWN AFTER PAYMENT IS IN ESCROW) */}
                        {isDeliveryOrder && isPaidOrder && !isSelfOrd && transportMeta && (
                          <div className="bg-purple-50/70 border border-purple-200/80 rounded-lg px-2 py-1.5 space-y-1 text-[11px] leading-tight">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase tracking-wider text-purple-800 flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-[#AF2EBF]" />
                                <span>Buyer Delivery Address (Paid Escrow)</span>
                              </span>
                              <span className="text-[9.5px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                                Delivery: ₦{safeDeliveryFee.toLocaleString('en-NG')}
                              </span>
                            </div>
                            <p className="font-semibold text-slate-900 leading-snug">
                              {transportMeta.address.fullFormatted}
                            </p>
                            <div className="flex items-center justify-between text-[10px] text-slate-600">
                              <span>
                                Route: <strong>{transportMeta.route_label}</strong>
                              </span>
                              {transportMeta.address.phone && (
                                <a
                                  href={`tel:${transportMeta.address.phone}`}
                                  className="text-[#AF2EBF] font-bold flex items-center gap-0.5 hover:underline"
                                >
                                  <Phone className="w-2.5 h-2.5" />
                                  <span>{transportMeta.address.phone}</span>
                                </a>
                              )}
                            </div>

                            {transportMeta.rider && (
                              <div className="p-1.5 rounded bg-sky-50 border border-sky-200 text-[10.5px]">
                                <span className="font-bold text-sky-900 block">
                                  🏍️ Rider: {transportMeta.rider.name} ({transportMeta.rider.phone})
                                </span>
                                <span className="text-[9.5px] font-mono text-sky-700">
                                  Tracking Code: {transportMeta.rider.trackingCode}
                                </span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Self-Order Block OR Disputed Banner OR Delivery Dispatch Flow / Secret Key Claim */}
                        {isSelfOrd ? (
                          <div className="pt-1 border-t border-rose-200/70 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-black">
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>Self Order - Cannot Claim</span>
                            </span>
                            <button
                              type="button"
                              disabled
                              className="h-9 px-3 bg-slate-200 text-slate-500 text-[12px] font-bold rounded-lg cursor-not-allowed flex items-center gap-1"
                            >
                              <Lock className="w-3 h-3" />
                              <span>Claim Disabled</span>
                            </button>
                          </div>
                        ) : isCancelled ? (
                          <div className="pt-1 border-t border-rose-100 flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {String(order.status || '').toUpperCase() === 'CANCELLED_BY_SELLER'
                                ? 'Cancelled by Seller — Escrow refunded to Buyer & stock released'
                                : 'Order Cancelled — Escrow refunded to Buyer & stock released'}
                            </span>
                          </div>
                        ) : isDisputed ? (
                          <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 space-y-0.5">
                            <p className="font-bold text-rose-700 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>Dispute Open (Kaya bai yi ba) — Escrow Frozen</span>
                            </p>
                            {transportMeta?.dispute_reason && (
                              <p className="text-[10.5px] text-rose-700">
                                Buyer note: &ldquo;{transportMeta.dispute_reason}&rdquo;
                              </p>
                            )}
                          </div>
                        ) : !isDelivered ? (
                          <div className="space-y-1 pt-1 border-t border-slate-100">
                            {/* NAZNET TRANSPORT SELLER WORKFLOW FOR DELIVERY ORDERS */}
                            {isDeliveryOrder && (
                              <div className="space-y-1.5 pb-1">
                                {/* Quick Stage Progression Buttons */}
                                {(deliveryStage === 'paid_escrow' || deliveryStage === 'seller_preparing') && (
                                  <div className="flex items-center gap-1.5">
                                    {deliveryStage === 'paid_escrow' && (
                                      <button
                                        type="button"
                                        disabled={updatingDeliveryOrderId === order.id}
                                        onClick={() => handleAdvanceDeliveryStage(order, 'seller_preparing')}
                                        className="h-9 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-[12px] font-bold cursor-pointer"
                                      >
                                        Start Preparing
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={updatingDeliveryOrderId === order.id}
                                      onClick={() => handleAdvanceDeliveryStage(order, 'ready_for_pickup')}
                                      className="flex-1 h-9 px-3 rounded-lg bg-[#AF2EBF] hover:bg-[#9722a5] disabled:opacity-60 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                                    >
                                      {updatingDeliveryOrderId === order.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Package className="w-3.5 h-3.5" />
                                      )}
                                      <span>Mark Ready for Pickup</span>
                                    </button>
                                  </div>
                                )}

                                {/* Rider Assignment Form (visible from Ready for Pickup or anytime before Rider Picked Up) */}
                                {(deliveryStage === 'ready_for_pickup' ||
                                  deliveryStage === 'paid_escrow' ||
                                  deliveryStage === 'seller_preparing') && (
                                  <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1">
                                      <Truck className="w-3 h-3 text-[#AF2EBF]" />
                                      <span>Assign Dispatch Rider &amp; Tracking Code</span>
                                    </span>
                                    <div className="grid grid-cols-2 gap-1.5">
                                      <input
                                        type="text"
                                        placeholder="Rider Name *"
                                        value={riderForm.name}
                                        onChange={(e) =>
                                          setRiderForms((prev) => ({
                                            ...prev,
                                            [order.id]: { ...riderForm, name: e.target.value },
                                          }))
                                        }
                                        className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-[12px] font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                                      />
                                      <input
                                        type="tel"
                                        placeholder="Rider Phone *"
                                        value={riderForm.phone}
                                        onChange={(e) =>
                                          setRiderForms((prev) => ({
                                            ...prev,
                                            [order.id]: { ...riderForm, phone: e.target.value },
                                          }))
                                        }
                                        className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-[12px] font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                                      />
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="text"
                                        placeholder="Tracking Code"
                                        value={riderForm.trackingCode}
                                        onChange={(e) =>
                                          setRiderForms((prev) => ({
                                            ...prev,
                                            [order.id]: {
                                              ...riderForm,
                                              trackingCode: e.target.value.toUpperCase(),
                                            },
                                          }))
                                        }
                                        className="w-32 h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-[11px] font-mono font-bold text-slate-800 uppercase focus:outline-none focus:border-[#AF2EBF]"
                                      />
                                      <button
                                        type="button"
                                        disabled={updatingDeliveryOrderId === order.id}
                                        onClick={() =>
                                          handleAdvanceDeliveryStage(order, 'rider_picked_up', true)
                                        }
                                        className="flex-1 h-9 px-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-[12px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                                      >
                                        <Truck className="w-3.5 h-3.5" />
                                        <span>Rider Picked Up</span>
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {deliveryStage === 'rider_picked_up' && (
                                  <button
                                    type="button"
                                    disabled={updatingDeliveryOrderId === order.id}
                                    onClick={() => handleAdvanceDeliveryStage(order, 'on_the_way')}
                                    className="w-full h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Truck className="w-3.5 h-3.5" />
                                    <span>Mark On The Way</span>
                                  </button>
                                )}

                                {deliveryStage === 'on_the_way' && (
                                  <button
                                    type="button"
                                    disabled={updatingDeliveryOrderId === order.id}
                                    onClick={() => handleAdvanceDeliveryStage(order, 'delivered')}
                                    className="w-full h-9 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Mark Delivered to Buyer</span>
                                  </button>
                                )}

                                {deliveryStage === 'delivered' && (
                                  <div className="px-2 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-[11px] text-teal-800 font-bold flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                                    <span>
                                      Delivered — awaiting Buyer &ldquo;Confirm Received&rdquo;
                                      {autoConfirmBanner ? ` (${autoConfirmBanner})` : ''}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Row 4: Plain 3-Line Seller Charge Breakdown (12px font, no big background box) */}
                            <div className="space-y-0.5 text-[12px] leading-tight">
                              <div className="flex items-center justify-between text-slate-600">
                                <span>Shop Earnings:</span>
                                <span className="font-semibold text-slate-900 tabular-nums">
                                  ₦{grossShopEarnings.toLocaleString('en-NG')}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-rose-700">
                                <span>Naznet Charge (Seller):</span>
                                <span className="font-semibold tabular-nums">
                                  - ₦{pendingSellerCharge.sellerFee.toLocaleString('en-NG')}
                                </span>
                              </div>
                              <div className="flex items-center justify-between font-bold text-emerald-700">
                                <span>You Will Receive:</span>
                                <span className="tabular-nums">
                                  ₦{pendingSellerCharge.netSellerReceives.toLocaleString('en-NG')}
                                </span>
                              </div>
                              {safeDeliveryFee > 0 && (
                                <p className="text-[11px] font-semibold text-[#7C3AED] leading-tight">
                                  {formatClaimSplitConfirmation(
                                    pendingSellerCharge.netSellerReceives,
                                    safeDeliveryFee
                                  )}
                                </p>
                              )}
                            </div>

                            {/* Row 5: Secret Key Input + Claim Funds Button side by side (36px height) */}
                            <div className="flex items-center gap-1.5 pt-0.5">
                              <input
                                type="text"
                                placeholder="Enter Buyer Secret Key"
                                maxLength={6}
                                value={secretKeys[order.id] || ''}
                                onChange={(e) =>
                                  setSecretKeys({ ...secretKeys, [order.id]: e.target.value.toUpperCase() })
                                }
                                className="flex-1 min-w-0 h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-mono font-bold uppercase placeholder:text-[11px] focus:outline-none focus:border-[#AF2EBF]"
                              />
                              <button
                                type="button"
                                disabled={claimingOrderId === order.id}
                                onClick={() => handleVerifySecretKey(order.id)}
                                className="h-9 px-3 bg-[#AF2EBF] hover:bg-[#9722a5] disabled:opacity-60 text-white text-[12px] font-bold rounded-lg transition cursor-pointer shadow-xs flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
                              >
                                {claimingOrderId === order.id ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Claiming...</span>
                                  </>
                                ) : (
                                  <span>Claim Funds</span>
                                )}
                              </button>
                            </div>

                            {/* Row 6: Cancel / Reject & Release Stock as small text link */}
                            {(!isDeliveryOrder ||
                              (deliveryStage !== 'rider_picked_up' &&
                                deliveryStage !== 'on_the_way' &&
                                deliveryStage !== 'delivered')) && (
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setCancelSellerOrderTarget(order)}
                                  className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 hover:underline inline-flex items-center gap-0.5 cursor-pointer leading-tight"
                                >
                                  <X className="w-3 h-3" />
                                  <span>Cancel / Reject &amp; Release Stock</span>
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="pt-1 border-t border-slate-100 space-y-0.5 text-[12px] leading-tight">
                            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-600">
                              <span className="flex items-center gap-1">
                                <Check className="w-3.5 h-3.5" />
                                <span>Escrow released &amp; added to Shop Wallet ✓</span>
                              </span>
                              {order.escrow_claimed_at && (
                                <span className="text-[10px] text-slate-400 font-mono shrink-0">
                                  {new Date(order.escrow_claimed_at).toLocaleDateString('en-NG')}
                                </span>
                              )}
                            </div>
                            {(safeDeliveryFee > 0 || storedSellerFee > 0) && (
                              <div className="space-y-0.5 text-[11.5px]">
                                <div className="flex items-center justify-between text-slate-600">
                                  <span>Shop Earnings: ₦{grossShopEarnings.toLocaleString('en-NG')}</span>
                                  {storedSellerFee > 0 && (
                                    <span className="text-rose-700 font-semibold">
                                      Naznet Charge: -₦{storedSellerFee.toLocaleString('en-NG')}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-emerald-700 font-bold">
                                    Credited: ₦{safeProductAmount.toLocaleString('en-NG')}
                                  </span>
                                  {safeDeliveryFee > 0 && (
                                    <span className="text-[#7C3AED] font-semibold">
                                      Delivery to Naznet: ₦{safeDeliveryFee.toLocaleString('en-NG')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {secretKeyFeedback && secretKeyFeedback.orderId === order.id && (
                    <p
                      className={`text-[10px] font-bold ${
                        secretKeyFeedback.success ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {secretKeyFeedback.message}
                    </p>
                  )}
                </div>
              );
              })
            )}
          </div>
        )}

        {/* ----------------- TAB 2: PRODUCTS & INVENTORY STORE ----------------- */}
        {activeTab === 'products' && (
          <div className="space-y-3">
            {/* Header Row */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-xs font-black text-slate-900 block">
                  Store Inventory ({products.length}/{MAX_VENDOR_PRODUCTS})
                </span>
                <span className="text-[10px] text-slate-500">
                  Edit prices, manage stock levels &amp; restock anytime
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (myShop.status !== 'active') {
                      showToast('Your shop is waiting for Admin approval.');
                      return;
                    }
                    if (products.length >= MAX_VENDOR_PRODUCTS) {
                      showToast(`Maximum limit of ${MAX_VENDOR_PRODUCTS} products reached for your shop.`);
                      return;
                    }
                    setEditingProduct(null);
                    setIsAddProductOpen(true);
                  }}
                  className="px-3 py-1.5 bg-[#AF2EBF] hover:bg-[#9722a5] text-white text-xs font-bold rounded-xl transition flex items-center gap-1 shadow-xs cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Product</span>
                </button>
              </div>
            </div>

            {/* Inventory Summary Stats (Total Products, Stock Value, Low Stock <5, Out of Stock 0) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="bg-white border border-slate-200 rounded-2xl p-2.5 shadow-xs">
                <span className="text-[9.5px] font-bold text-slate-500 uppercase tracking-wide block">
                  Total Products
                </span>
                <span className="text-sm font-black text-slate-900 mt-0.5 block">
                  {inventoryStats.totalProducts}
                </span>
              </div>
              <div className="bg-white border border-purple-200/80 rounded-2xl p-2.5 shadow-xs">
                <span className="text-[9.5px] font-bold text-purple-700 uppercase tracking-wide block">
                  Total Stock Value
                </span>
                <span className="text-sm font-black text-[#AF2EBF] mt-0.5 block truncate">
                  ₦{inventoryStats.totalStockValue.toLocaleString('en-NG')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInventoryFilter('low_stock')}
                className="bg-orange-50/80 border border-orange-200 rounded-2xl p-2.5 shadow-xs text-left hover:border-orange-400 transition cursor-pointer"
              >
                <span className="text-[9.5px] font-bold text-orange-700 uppercase tracking-wide block">
                  Low Stock (≤5)
                </span>
                <span className="text-sm font-black text-orange-600 mt-0.5 block">
                  {inventoryStats.lowStockCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setInventoryFilter('out_of_stock')}
                className="bg-rose-50/80 border border-rose-200 rounded-2xl p-2.5 shadow-xs text-left hover:border-rose-400 transition cursor-pointer"
              >
                <span className="text-[9.5px] font-bold text-rose-700 uppercase tracking-wide block">
                  Out of Stock (0)
                </span>
                <span className="text-sm font-black text-rose-600 mt-0.5 block">
                  {inventoryStats.outOfStockCount}
                </span>
              </button>
            </div>

            {/* Instant Product Search + Sort Dropdown */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={inventorySearchQuery}
                  onChange={(e) => setInventorySearchQuery(e.target.value)}
                  placeholder="Search your products... e.g. Klin, RIGA, Takalmi"
                  aria-label="Search your shop products"
                  className="w-full pl-8 pr-8 py-2 bg-white border border-slate-200 focus:border-[#AF2EBF] focus:ring-2 focus:ring-purple-100 rounded-xl text-xs font-medium text-slate-900 placeholder:text-slate-400 outline-none shadow-xs transition"
                />
                {inventorySearchQuery && (
                  <button
                    type="button"
                    onClick={() => setInventorySearchQuery('')}
                    aria-label="Clear product search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer transition"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <select
                value={inventorySort}
                onChange={(e) =>
                  setInventorySort(
                    e.target.value as 'newest' | 'name_asc' | 'price_asc' | 'price_desc' | 'stock_asc'
                  )
                }
                aria-label="Sort products"
                className="shrink-0 py-2 pl-2.5 pr-6 bg-white border border-slate-200 focus:border-[#AF2EBF] rounded-xl text-[11px] font-bold text-slate-700 outline-none shadow-xs cursor-pointer"
              >
                <option value="newest">Sort: Newest</option>
                <option value="name_asc">Name A-Z</option>
                <option value="price_asc">Price Low-High</option>
                <option value="price_desc">Price High-Low</option>
                <option value="stock_asc">Stock Low-High</option>
              </select>
            </div>

            {inventorySearchQuery.trim() && (
              <div className="flex items-center justify-between text-[10.5px] px-1">
                <span className="text-slate-600 font-medium">
                  Showing <strong className="text-slate-900">{filteredInventoryProducts.length}</strong>{' '}
                  {filteredInventoryProducts.length === 1 ? 'product' : 'products'} for &apos;
                  <span className="font-bold text-[#AF2EBF]">{inventorySearchQuery.trim()}</span>&apos;
                </span>
                <button
                  type="button"
                  onClick={() => setInventorySearchQuery('')}
                  className="text-[#AF2EBF] font-bold hover:underline cursor-pointer"
                >
                  Clear Search
                </button>
              </div>
            )}

            {/* Inventory Filter Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
              {(
                [
                  { id: 'all', label: `All (${inventoryStats.totalProducts})` },
                  { id: 'in_stock', label: `In Stock (${inventoryStats.inStockCount})` },
                  { id: 'low_stock', label: `Low Stock ≤5 (${inventoryStats.lowStockCount})` },
                  { id: 'out_of_stock', label: `Out of Stock (${inventoryStats.outOfStockCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInventoryFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-full text-[10.5px] font-bold whitespace-nowrap transition cursor-pointer ${
                    inventoryFilter === tab.id
                      ? tab.id === 'out_of_stock'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : tab.id === 'low_stock'
                        ? 'bg-orange-500 text-white shadow-xs'
                        : 'bg-[#AF2EBF] text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {products.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-2">
                <Package className="w-10 h-10 text-slate-300 mx-auto" />
                <h4 className="text-xs font-bold text-slate-700">No products added yet</h4>
                <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                  Click &quot;+ Add Product&quot; to list your first item on Naznet Market.
                </p>
              </div>
            ) : filteredInventoryProducts.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 text-center space-y-2.5">
                {inventorySearchQuery.trim() ? (
                  <>
                    <Search className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-bold text-slate-700">
                      No product found for &apos;{inventorySearchQuery.trim()}&apos;
                    </p>
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setInventorySearchQuery('')}
                        className="px-3.5 py-1.5 rounded-xl bg-[#AF2EBF] text-white font-bold text-[11px] cursor-pointer shadow-xs"
                      >
                        Clear Search
                      </button>
                      {inventoryFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={() => {
                            setInventorySearchQuery('');
                            setInventoryFilter('all');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-purple-50 text-[#AF2EBF] font-bold text-[11px] cursor-pointer"
                        >
                          Show All Products
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <Package className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-bold text-slate-700">No products in this filter</p>
                    <button
                      type="button"
                      onClick={() => setInventoryFilter('all')}
                      className="px-3 py-1.5 rounded-xl bg-purple-50 text-[#AF2EBF] font-bold text-[11px] cursor-pointer"
                    >
                      Show All Products
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {filteredInventoryProducts.map((prod) => {
                  const primaryImg =
                    (Array.isArray(prod.images) && prod.images[0]) ||
                    prod.image_url ||
                    getCategoryPlaceholderImage(prod.category);
                  const photoCount = Array.isArray(prod.images) ? prod.images.length : prod.image_url ? 1 : 0;
                  const oldP = Number(prod.old_price || 0);
                  const pctOff =
                    Number(prod.discount_percent || 0) > 0
                      ? Number(prod.discount_percent)
                      : oldP > prod.price && prod.price > 0
                      ? Math.round(((oldP - prod.price) / oldP) * 100)
                      : 0;
                  const serviceFlag = isServiceCategory(prod.category);
                  const isUnlimited = Boolean(prod.unlimited_stock) || serviceFlag;
                  const stockMetrics = getProductStockMetrics(prod);
                  const physicalStockVal = stockMetrics.stock;
                  const reservedStockVal = stockMetrics.reservedStock;
                  const availStockVal = stockMetrics.availableStock;
                  const stockBadge = getInventoryStockBadge(availStockVal, {
                    isService: serviceFlag,
                    isUnlimited: Boolean(prod.unlimited_stock),
                    reservedStock: reservedStockVal,
                  });
                  const isUpdatingThisStock = quickUpdatingStockId === prod.id;

                  return (
                    <div
                      key={prod.id}
                      className={`bg-white border rounded-2xl overflow-hidden shadow-xs flex flex-col justify-between ${
                        stockBadge.tier === 'out'
                          ? 'border-rose-300 ring-1 ring-rose-100'
                          : stockBadge.tier === 'low'
                          ? 'border-orange-200'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="h-28 w-full bg-slate-100 relative">
                        <img
                          src={getThumbnailUrl(primaryImg)}
                          alt={prod.name}
                          loading="lazy"
                          decoding="async"
                          onError={(e) =>
                            handleOptimizedImageError(
                              e.currentTarget,
                              primaryImg,
                              getCategoryPlaceholderImage(prod.category)
                            )
                          }
                          className={`w-full h-full object-cover ${
                            stockBadge.tier === 'out' ? 'opacity-70 grayscale-[30%]' : ''
                          }`}
                        />
                        {pctOff > 0 && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-[#ff6b00] text-white font-black text-[9px] shadow-xs">
                            -{pctOff}% OFF
                          </span>
                        )}
                        {/* Color-Coded Stock Badge: Green >10, Orange 1-10, Red 0 Out of Stock */}
                        <span
                          className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-md font-black text-[9px] shadow-xs ${stockBadge.badgeClass}`}
                        >
                          {stockBadge.label}
                        </span>
                        {photoCount > 1 && (
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/70 text-white font-bold text-[8px]">
                            1/{photoCount}
                          </span>
                        )}
                      </div>

                      <div className="p-2.5 flex-1 flex flex-col justify-between space-y-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 flex-wrap">
                            {prod.condition && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[8px] font-bold">
                                {prod.condition}
                              </span>
                            )}
                            {prod.negotiable && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[8px] font-bold">
                                Negotiable
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs font-bold text-slate-900 truncate" title={prod.name}>
                            {prod.name}
                          </h4>
                          {prod.description && (
                            <p className="text-[10px] text-slate-500 line-clamp-1">{prod.description}</p>
                          )}
                          <div className="flex items-baseline gap-1.5">
                            <p className="text-xs font-black text-[#AF2EBF]">
                              ₦{Number(prod.price || 0).toLocaleString()}
                            </p>
                            {oldP > prod.price && (
                              <span className="text-[9px] text-slate-400 line-through">
                                ₦{oldP.toLocaleString()}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Quick Stock Management Controls ([-], Available & Reserved Stock, [+], + Add Stock) */}
                        {!isUnlimited && (
                          <div className="space-y-1.5 pt-1.5 border-t border-slate-100">
                            <div className="flex items-center justify-between gap-1 bg-slate-50 border border-slate-200/80 rounded-xl p-1">
                              <button
                                type="button"
                                disabled={physicalStockVal <= reservedStockVal || isUpdatingThisStock}
                                onClick={() => handleQuickAdjustStock(prod, -1)}
                                className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 disabled:opacity-40 flex items-center justify-center cursor-pointer transition"
                                title="Reduce Stock by 1"
                                aria-label="Reduce stock"
                              >
                                <Minus className="w-3 h-3" />
                              </button>

                              <span
                                className={`text-[10px] font-black text-center truncate px-1 ${
                                  availStockVal <= 0
                                    ? 'text-rose-600'
                                    : availStockVal <= 5
                                    ? 'text-orange-600'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {isUpdatingThisStock
                                  ? '...'
                                  : availStockVal <= 0
                                  ? '0 Available'
                                  : `${availStockVal} Available`}
                              </span>

                              <button
                                type="button"
                                disabled={isUpdatingThisStock}
                                onClick={() => handleQuickAdjustStock(prod, 1)}
                                className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 disabled:opacity-40 flex items-center justify-center cursor-pointer transition"
                                title="Add 1 to Stock"
                                aria-label="Add stock"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>

                            {reservedStockVal > 0 && (
                              <div className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[9px] font-bold text-amber-800 leading-tight text-center">
                                {reservedStockVal} Reserved for Pending Orders
                                <span className="text-amber-600 font-semibold"> • Total: {physicalStockVal}</span>
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setRestockProduct(prod);
                                setRestockAddQty('5');
                                setRestockCostPrice('');
                                setRestockError(null);
                              }}
                              className="w-full py-1.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] flex items-center justify-center gap-1 transition cursor-pointer shadow-xs"
                            >
                              <PackagePlus className="w-3 h-3 shrink-0" />
                              <span>+ Add Stock</span>
                            </button>
                          </div>
                        )}

                        {/* Edit & Delete Buttons */}
                        <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(prod);
                              setIsAddProductOpen(true);
                            }}
                            className="py-1.5 px-2 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[#AF2EBF] font-bold text-[10px] flex items-center justify-center gap-1 transition cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3 shrink-0" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmProduct(prod)}
                            className="py-1.5 px-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 font-bold text-[10px] flex items-center justify-center gap-1 transition cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3 shrink-0" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {hasMoreProducts && (
                  <button
                    type="button"
                    onClick={handleLoadMoreMerchantProducts}
                    disabled={isLoadingMoreProducts}
                    className="w-full py-2.5 rounded-2xl bg-white hover:bg-purple-50 border border-purple-200 text-purple-800 font-black text-xs flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                  >
                    {isLoadingMoreProducts ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading more products...</span>
                      </>
                    ) : (
                      <span>Load More Products (20 at a time)</span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* ----------------- TAB 2B: MY SHOP RIDERS (GOODS TRANSPORT) ----------------- */}
        {activeTab === 'riders' && (
          <div className="space-y-3">
            <div className="bg-white border border-slate-200 rounded-3xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-purple-100 text-[#AF2EBF] flex items-center justify-center shrink-0">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      My Shop Riders (Goods Transport)
                    </h3>
                    <p className="text-[10px] text-slate-500">
                      Only riders added here appear when buyers tap &quot;Contact Shop&apos;s Riders&quot;
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-purple-100 text-[#AF2EBF] text-[10px] font-black shrink-0">
                  {shopRiders.length} Rider{shopRiders.length === 1 ? '' : 's'}
                </span>
              </div>

              <form onSubmit={handleSaveShopRider} className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                      Rider Name <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Musa Goods Transport"
                      value={riderNameInput}
                      onChange={(e) => setRiderNameInput(e.target.value)}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                      Phone Number <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      placeholder="080XXXXXXXX"
                      value={riderPhoneInput}
                      onChange={(e) => setRiderPhoneInput(e.target.value)}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                      Vehicle Type <span className="text-rose-600">*</span>
                    </label>
                    <select
                      value={riderVehicleInput}
                      onChange={(e) => setRiderVehicleInput(e.target.value as RiderVehicleType)}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                    >
                      {RIDER_VEHICLE_OPTIONS.map((v) => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-700 mb-0.5">
                      Plate Number (optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. KNO-234-AA"
                      value={riderPlateInput}
                      onChange={(e) => setRiderPlateInput(e.target.value)}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[#AF2EBF] text-[11px] font-bold cursor-pointer">
                    {isUploadingRiderPhoto ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {riderPhotoInput ? 'Change Rider Photo (Optional)' : 'Upload Rider Photo (Optional)'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleRiderPhotoFileChange}
                      className="hidden"
                    />
                  </label>
                  {riderPhotoInput && (
                    <div className="relative shrink-0">
                      <img
                        src={riderPhotoInput}
                        alt="Rider preview"
                        className="w-9 h-9 rounded-xl object-cover border border-purple-300"
                      />
                      <button
                        type="button"
                        onClick={() => setRiderPhotoInput('')}
                        className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                        aria-label="Remove rider photo"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isSavingRider || isUploadingRiderPhoto}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
                  >
                    {isSavingRider ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>{editingRiderId ? 'Update Rider' : 'Add Rider'}</span>
                  </button>
                  {editingRiderId && (
                    <button
                      type="button"
                      onClick={resetRiderForm}
                      className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </div>

            {/* Registered Riders List for this Shop */}
            {isLoadingRiders ? (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
                <span>Loading your shop riders...</span>
              </div>
            ) : shopRiders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-3xl p-6 text-center space-y-1.5">
                <Truck className="w-8 h-8 text-purple-400 mx-auto" />
                <p className="text-xs font-black text-slate-800">No Riders Added Yet</p>
                <p className="text-[10.5px] text-slate-500">
                  Add your trusted goods transport riders above
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {shopRiders.map((rider) => (
                  <div
                    key={rider.id}
                    className="bg-white border border-slate-200 rounded-2xl p-3 shadow-xs flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {rider.photo ? (
                        <img
                          src={getThumbnailUrl(rider.photo)}
                          alt={rider.name}
                          className="w-11 h-11 rounded-xl object-cover border border-purple-200 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-xl bg-purple-100 text-[#AF2EBF] font-black text-sm flex items-center justify-center shrink-0">
                          {rider.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h4 className="text-xs font-black text-slate-900 truncate">{rider.name}</h4>
                        <p className="text-[10.5px] font-mono text-slate-600">{rider.phone}</p>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 text-[#AF2EBF] border border-purple-200 text-[9.5px] font-bold">
                            <Truck className="w-3 h-3 shrink-0" />
                            <span>{formatVehicleTypeLabel(rider.vehicleType)}</span>
                          </span>
                          {rider.plateNumber && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9.5px] font-mono font-bold">
                              {rider.plateNumber}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEditRider(rider)}
                        className="p-2 rounded-xl bg-slate-100 hover:bg-purple-100 text-slate-700 hover:text-[#AF2EBF] cursor-pointer"
                        aria-label="Edit rider"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingRiderId === rider.id}
                        onClick={() => handleDeleteShopRider(rider.id)}
                        className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer disabled:opacity-50"
                        aria-label="Delete rider"
                      >
                        {deletingRiderId === rider.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ----------------- TAB 3: WALLET ----------------- */}
        {activeTab === 'wallet' && (
          <div className="space-y-3">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xs space-y-3.5">
              <h3 className="text-sm font-black text-slate-900">Wallet &amp; Earnings</h3>

              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <div className="bg-slate-900 text-white rounded-2xl p-3">
                  <span className="text-[10px] text-purple-200 font-semibold block">
                    Shop Available Balance
                  </span>
                  <span className="text-base font-black text-white mt-0.5 block">
                    {shopAvailableFormatted}
                  </span>
                </div>
                <div className="bg-amber-50 border border-amber-200/80 rounded-2xl p-3">
                  <span className="text-[10px] text-amber-700 font-semibold block">
                    Pending Escrow
                  </span>
                  <span className="text-base font-black text-amber-900 mt-0.5 block">
                    {shopPendingFormatted}
                  </span>
                </div>
              </div>

              <div className="p-3.5 bg-purple-50 rounded-2xl border border-purple-200 flex justify-between items-center gap-3">
                <div>
                  <span className="text-[10px] text-purple-700 font-bold block">
                    Available to Withdraw
                  </span>
                  <span className="text-lg font-black text-purple-950">
                    {shopAvailableFormatted}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsWithdrawOpen(true)}
                  disabled={shopAvailable <= 0}
                  className="px-3.5 py-2 bg-[#AF2EBF] text-white text-xs font-bold rounded-xl shadow-sm hover:bg-[#9722a5] transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                >
                  {shopAvailable <= 0 ? 'No funds to withdraw' : 'Withdraw Now'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                  <span className="text-slate-500 block">Delivered Earnings</span>
                  <span className="text-sm font-black text-slate-900 mt-0.5 block">
                    ₦{shopBalanceSnapshot.completedOrdersTotal.toLocaleString('en-NG')}
                  </span>
                </div>
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                  <span className="text-slate-500 block">Withdrawn to Wallet</span>
                  <span className="text-sm font-black text-emerald-700 mt-0.5 block">
                    ₦{shopBalanceSnapshot.withdrawnTotal.toLocaleString('en-NG')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ----------------- TAB 4: SETTINGS (EDIT SHOP + 3-PHOTO VERIFICATION UPLOAD) ----------------- */}
        {activeTab === 'settings' && (
          <div className="bg-white border border-slate-200 rounded-3xl p-4 shadow-xs space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Edit {shopTheme.shortNoun} &amp; Verification Photos
                </h3>
                <p className="text-[10px] text-slate-500">
                  Manage your {shopTheme.category} profile photos, RC number, and contact info
                </p>
              </div>
              <button
                type="button"
                onClick={openOwnBusinessProfile}
                className="px-2.5 py-1.5 rounded-xl bg-purple-100 hover:bg-purple-200 text-[#AF2EBF] font-black text-[10px] shrink-0 cursor-pointer"
              >
                Preview {shopTheme.shortNoun} Page &gt;
              </button>
            </div>

            {shopEditFeedback && (
              <div
                className={`p-2.5 rounded-xl border text-[11px] font-bold ${
                  shopEditFeedback.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                {shopEditFeedback.msg}
              </div>
            )}

            {/* Live Single Shop 3-Photo Header Preview + Upload Slots */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-slate-800">
                  Single Shop 3-Photo Header Preview
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                    myShop.cac_verified
                      ? 'bg-emerald-100 text-emerald-700'
                      : editCacUrl
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {myShop.cac_verified
                    ? 'CAC Verified by Admin'
                    : editCacUrl
                    ? 'CAC Pending Verification'
                    : 'CAC Not Uploaded Yet'}
                </span>
              </div>

              {/* 3-Photo Header Live Preview (Matches Single Shop Page: [CAC Certificate] [Shop Owner] [Shop Logo]) */}
              <div className="bg-[#0F0826] border border-purple-700/40 rounded-2xl p-2 flex items-end justify-center gap-2.5 sm:gap-4">
                {/* 1. CAC Certificate (LEFT - SMALL 90x120 Rounded 12px + 2px Green Border) */}
                <div className="flex flex-col items-center shrink-0">
                  <div className="relative w-[86px] min-[375px]:w-[90px] h-[120px] rounded-[12px] overflow-hidden bg-slate-800/90 border-2 border-emerald-500 flex items-center justify-center">
                    {editCacUrl ? (
                      <img
                        src={getThumbnailUrl(editCacUrl)}
                        alt="CAC Certificate"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => handleOptimizedImageError(e.currentTarget, editCacUrl)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-0.5 px-1 text-center">
                        <Lock className="w-4 h-4 text-slate-400" />
                        <span className="text-[8px] font-bold text-slate-300 leading-tight">
                          No CAC
                        </span>
                      </div>
                    )}
                    <span
                      className={`absolute bottom-1 left-1 right-1 text-center py-0.5 rounded text-[6.5px] font-black truncate px-1 ${
                        myShop.cac_verified
                          ? 'bg-emerald-600/90 text-white'
                          : editCacUrl
                          ? 'bg-amber-500/90 text-slate-950'
                          : 'bg-slate-900/90 text-slate-300'
                      }`}
                    >
                      {myShop.cac_verified
                        ? 'CAC Verified'
                        : editCacUrl
                        ? 'Pending'
                        : 'Upload'}
                    </span>
                  </div>
                  <span className="text-[12px] font-bold text-slate-300 mt-1.5">CAC Certificate</span>
                </div>

                {/* 2. Shop Owner (MIDDLE - MEDIUM 115x145 Rounded Rectangle 12px + 3px Orange Border #FF7A00) */}
                <div className="flex flex-col items-center shrink-0">
                  <div className="relative w-[115px] h-[145px] rounded-[12px] overflow-hidden bg-slate-900 border-[3px] border-[#FF7A00] flex items-center justify-center shadow-md shadow-orange-500/20">
                    <span className="absolute top-1.5 left-1/2 -translate-x-1/2 z-10 px-[8px] py-[3px] rounded-full bg-[#FF7A00] text-white text-[11px] font-black uppercase tracking-wider leading-none shadow-sm">
                      OWNER
                    </span>
                    {editOwnerPhotoUrl ? (
                      <img
                        src={getThumbnailUrl(editOwnerPhotoUrl)}
                        alt="Shop Owner"
                        loading="lazy"
                        decoding="async"
                        onError={(e) => handleOptimizedImageError(e.currentTarget, editOwnerPhotoUrl)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-9 h-9 text-orange-300" />
                    )}
                  </div>
                  <span className="text-[13px] font-bold text-orange-300 mt-1.5">Shop Owner</span>
                </div>

                {/* 3. Shop Logo (RIGHT - Circular 84x84 Gold Border) */}
                <div className="flex flex-col items-center shrink-0">
                  <div className="h-[145px] flex items-center justify-center">
                    <div className="w-[84px] h-[84px] rounded-full overflow-hidden bg-gradient-to-br from-purple-900 to-indigo-950 border-[3px] border-[#FFD700] flex items-center justify-center shadow-md shadow-amber-500/20">
                      {editLogoUrl ? (
                        <img
                          src={getThumbnailUrl(editLogoUrl)}
                          alt="Shop Logo"
                          loading="lazy"
                          decoding="async"
                          onError={(e) => handleOptimizedImageError(e.currentTarget, editLogoUrl)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-lg font-black text-[#FFD700]">
                          {(myShop.name || 'S').slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-[#FFD700] mt-1.5">Shop Logo</span>
                </div>
              </div>

              {(editLogoUrl || editOwnerPhotoUrl) && (
                <button
                  type="button"
                  disabled={isSwappingPhotos}
                  onClick={async () => {
                    if (!myShop || isSwappingPhotos) return;
                    setIsSwappingPhotos(true);
                    const nextLogo = editOwnerPhotoUrl || null;
                    const nextOwner = editLogoUrl || null;
                    const res = await swapShopLogoAndOwnerInSupabase(
                      myShop.id,
                      nextLogo,
                      nextOwner
                    );
                    setIsSwappingPhotos(false);
                    if (res.success) {
                      setEditLogoUrl(nextLogo || '');
                      setEditOwnerPhotoUrl(nextOwner || '');
                      setMyShop((prev) =>
                        prev
                          ? {
                              ...prev,
                              logo_url: nextLogo || undefined,
                              owner_photo_url: nextOwner || undefined,
                            }
                          : prev
                      );
                      showToast('Shop Logo & Owner Photo swapped cleanly ✓');
                      setShopEditFeedback({
                        ok: true,
                        msg: 'Swapped Shop Logo and Owner Photo!',
                      });
                    } else {
                      setShopEditFeedback({
                        ok: false,
                        msg: res.error || 'Could not swap photos.',
                      });
                    }
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>
                    {isSwappingPhotos
                      ? 'Swapping Photos...'
                      : 'Photos look swapped? Swap Shop Logo ↔ Owner Photo'}
                  </span>
                </button>
              )}

              {/* 3 Upload Buttons - Exact Order: 1. Shop Logo -> logo_url, 2. Shop Owner Photo -> owner_photo_url, 3. CAC Certificate -> cac_certificate_url */}
              <div className="grid grid-cols-3 gap-2">
                {([
                  {
                    key: 'logo' as const,
                    label: '1. Shop Logo',
                    successToast: 'Shop Logo Uploaded ✓',
                    url: editLogoUrl,
                    setter: setEditLogoUrl,
                  },
                  {
                    key: 'owner' as const,
                    label: '2. Shop Owner Photo',
                    successToast: 'Owner Photo Uploaded ✓',
                    url: editOwnerPhotoUrl,
                    setter: setEditOwnerPhotoUrl,
                  },
                  {
                    key: 'cac' as const,
                    label: '3. CAC Certificate',
                    successToast: 'CAC Uploaded - Pending Verification ✓',
                    url: editCacUrl,
                    setter: setEditCacUrl,
                  },
                ]).map((slot) => (
                  <label
                    key={slot.key}
                    className={`py-2.5 px-2 rounded-xl border-2 border-dashed flex flex-col items-center justify-center text-center cursor-pointer transition ${
                      slot.key === 'owner'
                        ? 'border-[#ff6b00] bg-orange-50/70 hover:bg-orange-100/70'
                        : 'border-purple-300 bg-slate-50 hover:border-[#AF2EBF] hover:bg-purple-50/50'
                    }`}
                  >
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (ev) => {
                        const file = ev.target.files?.[0];
                        ev.target.value = '';
                        if (!file) return;

                        setUploadingSlot(slot.key);
                        setShopEditFeedback(null);

                        const res = await uploadShopDocumentToSupabase(myShop.id, slot.key, file, {
                          shopId: myShop.id,
                        });
                        setUploadingSlot(null);

                        if (res.success && res.publicUrl) {
                          const newUrl = res.publicUrl;
                          slot.setter(newUrl);
                          setMyShop((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  ...(slot.key === 'logo'
                                    ? { logo_url: newUrl }
                                    : slot.key === 'owner'
                                    ? { owner_photo_url: newUrl }
                                    : { cac_certificate_url: newUrl, cac_verified: false }),
                                }
                              : prev
                          );
                          const saveRes = await saveShopDocumentUrlToSupabase(
                            myShop.id,
                            slot.key,
                            newUrl
                          );
                          if (!saveRes.success) {
                            setShopEditFeedback({
                              ok: false,
                              msg:
                                saveRes.error ||
                                'Photo uploaded, but saving to shop record failed. Please tap Save Profile.',
                            });
                          } else {
                            if (slot.key === 'logo') {
                              console.log('[ShopSettings] Saved logo_url to shops:', newUrl);
                            }
                            showToast(slot.successToast);
                            setShopEditFeedback({
                              ok: true,
                              msg: slot.successToast,
                            });
                          }
                        } else {
                          const friendlyErr =
                            res.error && !res.error.toLowerCase().includes('bucket not found')
                              ? res.error
                              : 'Storage not set up yet. Please contact Admin or try again.';
                          setShopEditFeedback({
                            ok: false,
                            msg: friendlyErr,
                          });
                        }
                      }}
                    />
                    {uploadingSlot === slot.key ? (
                      <div className="flex flex-col items-center gap-1 py-0.5">
                        <Loader2 className="w-4 h-4 text-[#AF2EBF] animate-spin" />
                        <span className="text-[9px] font-bold text-purple-700">Optimizing image...</span>
                      </div>
                    ) : (
                      <>
                        <Plus className="w-4 h-4 text-[#AF2EBF] mb-0.5" />
                        <span className="text-[9.5px] font-bold text-slate-800 leading-tight">
                          {slot.url ? `Change ${slot.label}` : `Upload ${slot.label}`}
                        </span>
                        <span className="text-[8px] text-slate-400">Any size • Auto-optimized</span>
                      </>
                    )}
                  </label>
                ))}
              </div>
            </div>

            <form
              onSubmit={async (ev) => {
                ev.preventDefault();
                if (!myShop || isSavingShopProfile) return;

                const normalizedCategory = normalizeBusinessCategory(editBusinessCategory);
                const trimmedRc = editCacRcNumber.trim();
                if (isCacRcRequiredForCategory(normalizedCategory) && !trimmedRc) {
                  setShopEditFeedback({
                    ok: false,
                    msg: 'CAC RC Number is required for Company / Factory / Farm',
                  });
                  return;
                }

                setIsSavingShopProfile(true);
                setShopEditFeedback(null);

                const newCacUploaded =
                  Boolean(editCacUrl) && editCacUrl !== (myShop.cac_certificate_url || '');

                // Always persist local supplement so business_category + cac_rc_number work immediately even before SQL runs
                saveShopCategoryMetaSupplement(myShop.id, {
                  businessCategory: normalizedCategory,
                  cacRcNumber: trimmedRc || undefined,
                  sellingLocation: editSellingLocation.trim() || undefined,
                });
                saveSellingLocationSupplement(`shop:${myShop.id}`, editSellingLocation.trim());
                if (myShop.owner_id) {
                  saveShopCategoryMetaSupplement(myShop.owner_id, {
                    businessCategory: normalizedCategory,
                    cacRcNumber: trimmedRc || undefined,
                    sellingLocation: editSellingLocation.trim() || undefined,
                  });
                  saveSellingLocationSupplement(`owner:${myShop.owner_id}`, editSellingLocation.trim());
                }

                const cleanEditSellingLoc = editSellingLocation.trim() || null;
                const fullUpdate: any = {
                  owner_name: editOwnerName.trim(),
                  phone: editPhone.trim(),
                  state: editState,
                  market_name: editMarketName.trim() || null,
                  market: [editMarketName.trim(), editState].filter(Boolean).join(', '),
                  sellingLocation: cleanEditSellingLoc,
                  selling_location: cleanEditSellingLoc,
                  stall_number: editStallNumber.trim() || null,
                  description: editDesc.trim(),
                  business_category: normalizedCategory,
                  cac_rc_number: trimmedRc || null,
                  logo_url: editLogoUrl || null,
                  owner_photo_url: editOwnerPhotoUrl || null,
                  cac_certificate_url: editCacUrl || null,
                  ...(newCacUploaded ? { cac_verified: false } : {}),
                };

                let { error } = await supabase
                  .from('shops')
                  .update(fullUpdate)
                  .eq('id', myShop.id);

                if (
                  error &&
                  (String(error.code || '') === '42703' ||
                    String(error.code || '') === 'PGRST204' ||
                    String(error.message || '').toLowerCase().includes('column') ||
                    String(error.message || '').toLowerCase().includes('schema cache'))
                ) {
                  // Retry without newer columns first
                  const {
                    business_category: _bc,
                    cac_rc_number: _rc,
                    sellingLocation: _sl1,
                    selling_location: _sl2,
                    ...withoutNewCols
                  } = fullUpdate;
                  const retryRes = await supabase
                    .from('shops')
                    .update(withoutNewCols)
                    .eq('id', myShop.id);
                  error = retryRes.error;

                  if (
                    error &&
                    (String(error.code || '') === '42703' ||
                      String(error.code || '') === 'PGRST204' ||
                      String(error.message || '').toLowerCase().includes('column') ||
                      String(error.message || '').toLowerCase().includes('schema cache'))
                  ) {
                    const fallbackRes = await supabase
                      .from('shops')
                      .update({
                        phone: editPhone.trim(),
                        market: [editMarketName.trim(), editState].filter(Boolean).join(', '),
                        description: editDesc.trim(),
                      })
                      .eq('id', myShop.id);
                    error = fallbackRes.error;
                  }
                }

                if (!error) {
                  try {
                    await supabase
                      .from('directory_businesses')
                      .update({
                        logo_url: editLogoUrl || null,
                        phone: editPhone.trim(),
                        state: editState,
                        market_name: editMarketName.trim() || null,
                        sellingLocation: cleanEditSellingLoc,
                        selling_location: cleanEditSellingLoc,
                        business_category: getBusinessCategoryTheme(normalizedCategory).dirKey,
                      })
                      .eq('shop_id', myShop.id);
                  } catch {
                    // ignore directory sync note
                  }
                }

                setIsSavingShopProfile(false);
                if (error) {
                  setShopEditFeedback({ ok: false, msg: error.message });
                } else {
                  setShopEditFeedback({
                    ok: true,
                    msg: `${shopTheme.shortNoun} profile & photos saved!`,
                  });
                  showToast(`${shopTheme.shortNoun} profile updated!`);
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new Event('naznet_merchants_updated'));
                  }
                  await loadMyShop();
                }
              }}
              className="space-y-2.5"
            >
              {/* Business Category & CAC RC Number */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Business Category
                  </label>
                  <select
                    value={editBusinessCategory}
                    onChange={(e) =>
                      setEditBusinessCategory(normalizeBusinessCategory(e.target.value))
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {BUSINESS_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    CAC RC No.{' '}
                    {isCacRcRequiredForCategory(editBusinessCategory) ? (
                      <span className="text-rose-600">*</span>
                    ) : (
                      <span className="text-slate-400">(Optional)</span>
                    )}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. RC 1823456"
                    value={editCacRcNumber}
                    onChange={(e) => setEditCacRcNumber(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    {getBusinessCategoryTheme(editBusinessCategory).ownerLabel}
                  </label>
                  <input
                    type="text"
                    value={editOwnerName}
                    onChange={(e) => setEditOwnerName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">State</label>
                  <select
                    value={editState}
                    onChange={(e) => setEditState(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  >
                    {NIGERIA_STATES_ALL.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">Market Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Sabon Gari Market"
                    value={editMarketName}
                    onChange={(e) => setEditMarketName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">
                  Where do you want to sell? *
                </label>
                <select
                  value={editSellingLocation}
                  onChange={(e) => setEditSellingLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                >
                  {SELLING_LOCATION_OPTIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">
                  Market Stall / Shop Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. Shop No. 12, Row B"
                  value={editStallNumber}
                  onChange={(e) => setEditStallNumber(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">
                  Business Description / Category
                </label>
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingShopProfile}
                className="w-full py-2.5 rounded-2xl bg-[#AF2EBF] hover:bg-[#9722a5] disabled:opacity-60 text-white font-black text-xs cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
              >
                {isSavingShopProfile ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving Shop Profile...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Save Shop Profile &amp; Photos</span>
                  </>
                )}
              </button>
            </form>
          </div>
        )}
      </div>

      {/* ----------------- MODAL: ADD / EDIT PRODUCT ----------------- */}
      <AddProductModal
        isOpen={isAddProductOpen}
        shop={{
          id: myShop.id,
          name: myShop.name,
          owner_id: myShop.owner_id,
          category: myShop.category,
          business_type: myShop.business_type,
          business_category: myShop.business_category,
          description: myShop.description,
          state: myShop.state,
          market_name: myShop.market_name,
          market: myShop.market,
          address: myShop.address,
          status: myShop.status,
          sellingLocation: resolveShopSellingLocation(myShop, editSellingLocation || myShop.state),
          selling_location: resolveShopSellingLocation(myShop, editSellingLocation || myShop.state),
        }}
        resolvedUserId={resolvedOwnerId || myShop.owner_id || ''}
        editingProduct={editingProduct}
        onClose={() => {
          setIsAddProductOpen(false);
          setEditingProduct(null);
        }}
        onSuccess={async (savedProductName, missingCols, isEdit) => {
          try {
            invalidateCachePrefix(`merchant_products_${myShop.id}`);
            let { data: dbProds, error: pErr } = await supabase
              .from('products')
              .select(MERCHANT_PRODUCT_LIST_COLUMNS)
              .eq('shop_id', myShop.id)
              .order('created_at', { ascending: false })
              .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1);
            if (pErr) {
              const fb = await supabase
                .from('products')
                .select(MERCHANT_PRODUCT_FALLBACK_COLUMNS)
                .eq('shop_id', myShop.id)
                .order('created_at', { ascending: false })
                .range(0, MERCHANT_PRODUCTS_PAGE_SIZE - 1);
              dbProds = fb.data as any;
            }
            if (Array.isArray(dbProds)) {
              const mapped = dbProds.map((p) => mergeProductWithSupplement(p));
              setProducts(mapped);
              setProductsOffset(mapped.length);
              setHasMoreProducts(mapped.length === MERCHANT_PRODUCTS_PAGE_SIZE);
              setCachedValue(
                `merchant_products_${myShop.id}`,
                { items: mapped, hasMore: mapped.length === MERCHANT_PRODUCTS_PAGE_SIZE, offset: mapped.length },
                300_000
              );
            }
          } catch (err) {
            console.log('Error refetching products:', err);
          }
          setIsAddProductOpen(false);
          setEditingProduct(null);
          setActiveTab('products');
          window.dispatchEvent(new CustomEvent('naznet_market_updated'));
          showToast(
            isEdit
              ? savedProductName
                ? `Product Updated ✓ - ${savedProductName}`
                : 'Product Updated ✓'
              : savedProductName
              ? `Product Added ✓ - ${savedProductName}`
              : 'Product Added ✓'
          );
          if (!isEdit) {
            confetti({ particleCount: 50, spread: 50, origin: { y: 0.6 } });
          }
        }}
      />

      {/* ----------------- MODAL: + ADD STOCK / RESTOCK ----------------- */}
      {restockProduct && (() => {
        const restockMetrics = getProductStockMetrics(restockProduct);
        const curStock = restockMetrics.stock;
        const addNum = Math.max(0, parseInt(restockAddQty, 10) || 0);
        const previewNewStock = curStock + addNum;
        const restockImg =
          (Array.isArray(restockProduct.images) && restockProduct.images[0]) ||
          restockProduct.image_url ||
          getCategoryPlaceholderImage(restockProduct.category);

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-3.5 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <PackagePlus className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-slate-900">Add Stock / Restock</h3>
                    <p className="text-[10px] text-slate-500 truncate">{restockProduct.name}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !isSavingRestock && setRestockProduct(null)}
                  className="p-1.5 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl">
                <img
                  src={getThumbnailUrl(restockImg)}
                  alt={restockProduct.name}
                  onError={(e) =>
                    handleOptimizedImageError(
                      e.currentTarget,
                      restockImg,
                      getCategoryPlaceholderImage(restockProduct.category)
                    )
                  }
                  className="w-12 h-12 rounded-xl object-cover shrink-0 border border-slate-200"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 truncate">{restockProduct.name}</p>
                  <p className="text-[11px] font-black text-[#AF2EBF]">
                    ₦{Number(restockProduct.price || 0).toLocaleString()}
                  </p>
                  <div className="flex items-center gap-1.5 mt-0.5 text-[10.5px] font-bold">
                    <span className="text-slate-500">Current:</span>
                    <span className={curStock <= 0 ? 'text-rose-600' : 'text-slate-800'}>
                      {curStock}
                    </span>
                    <span className="text-slate-400">&rarr;</span>
                    <span className="text-emerald-700 font-black">New: {previewNewStock}</span>
                  </div>
                </div>
              </div>

              <form onSubmit={handleConfirmRestock} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    How many to add? <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    placeholder="e.g. 5"
                    value={restockAddQty}
                    onChange={(e) => setRestockAddQty(e.target.value)}
                    autoFocus
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900 focus:outline-none focus:border-emerald-600"
                  />
                  <div className="flex items-center gap-1.5 mt-1.5">
                    {[5, 10, 20, 50].map((quick) => (
                      <button
                        key={quick}
                        type="button"
                        onClick={() => setRestockAddQty(String(quick))}
                        className={`flex-1 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                          restockAddQty === String(quick)
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50'
                        }`}
                      >
                        +{quick}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Cost Price per unit (₦, Optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    placeholder="Optional supplier cost e.g. 6500"
                    value={restockCostPrice}
                    onChange={(e) => setRestockCostPrice(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>

                {restockError && (
                  <p className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2">
                    {restockError}
                  </p>
                )}

                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-[11px]">
                  <span className="font-bold text-emerald-900">
                    {curStock} + {addNum} = New Stock
                  </span>
                  <span className="text-sm font-black text-emerald-700">{previewNewStock}</span>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSavingRestock}
                    onClick={() => setRestockProduct(null)}
                    className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingRestock || addNum <= 0}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                  >
                    {isSavingRestock ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Save Stock</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ----------------- MODAL: DELETE PRODUCT CONFIRMATION ----------------- */}
      {deleteConfirmProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-3.5 text-xs">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">Delete Product?</h3>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                  Are you sure you want to permanently remove{' '}
                  <span className="font-bold text-slate-900">{deleteConfirmProduct.name}</span> from
                  your shop? If you only ran out of stock, set stock to 0 instead.
                </p>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={isDeletingProduct}
                onClick={() => setDeleteConfirmProduct(null)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingProduct}
                onClick={handleConfirmDeleteProduct}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isDeletingProduct ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Product</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----------------- MODAL: WITHDRAW ----------------- */}
      {isWithdrawOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-black text-slate-900">Withdraw to Naznet Wallet</h3>
              <button
                type="button"
                onClick={() => setIsWithdrawOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleWithdraw} className="space-y-3">
              <div className="bg-purple-50/80 p-3 rounded-2xl border border-purple-200/60 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-purple-700 font-bold block">Available to withdraw:</span>
                  <span className="text-base font-black text-[#AF2EBF]">{shopAvailableFormatted}</span>
                </div>
                {shopAvailable > 0 && (
                  <button
                    type="button"
                    onClick={() => setWithdrawAmount(String(shopAvailable))}
                    className="px-2.5 py-1 bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold text-[10px] rounded-lg transition shadow-xs cursor-pointer active:scale-95"
                  >
                    Withdraw All
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  Amount to Withdraw (₦)
                </label>
                <input
                  type="number"
                  placeholder={`Enter amount (max ${shopAvailableFormatted})`}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>

              {withdrawFeedback && (
                <p
                  className={`text-xs font-bold p-2.5 rounded-xl ${
                    withdrawFeedback.toLowerCase().includes('insufficient') ||
                    withdrawFeedback.toLowerCase().includes('exceeds') ||
                    withdrawFeedback.toLowerCase().includes('valid') ||
                    withdrawFeedback.toLowerCase().includes('invalid') ||
                    withdrawFeedback.toLowerCase().includes('failed') ||
                    withdrawFeedback.toLowerCase().includes('rolled back')
                      ? 'text-rose-700 bg-rose-50 border border-rose-200'
                      : 'text-purple-700 bg-purple-50 border border-purple-200'
                  }`}
                >
                  {withdrawFeedback}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmittingWithdraw || shopAvailable <= 0}
                className="w-full py-3 bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold rounded-2xl shadow-md shadow-purple-900/20 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSubmittingWithdraw ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Processing Transfer...</span>
                  </>
                ) : (
                  <>
                    <Wallet className="w-4 h-4" />
                    <span>Confirm Withdrawal</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 6-Digit Customer Escrow Code Verification Modal (Seller) */}
      {escrowCodeModalInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-[92%] max-w-sm bg-white rounded-3xl shadow-2xl overflow-hidden text-slate-900">
            <div className="bg-gradient-to-r from-[#7C3AED] to-[#9333EA] text-white px-4 py-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-5 h-5 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-xs font-black leading-tight">
                    Enter 6-Digit Escrow Code from Customer
                  </h3>
                  <p className="text-[10.5px] text-purple-100 truncate">
                    {escrowCodeModalInvoice.invoice_number} • ₦
                    {escrowCodeModalInvoice.grand_total.toLocaleString('en-NG')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isClaimingInvoiceCode) {
                    setEscrowCodeModalInvoice(null);
                    setInvoiceCodeError(null);
                  }
                }}
                className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!escrowCodeModalInvoice || !myShop) return;
                const fullCode = escrowDigits.join('').trim();
                if (fullCode.length !== 6) {
                  setInvoiceCodeError('Enter all 6 numeric digits from the customer.');
                  return;
                }
                setInvoiceCodeError(null);
                setIsClaimingInvoiceCode(true);
                try {
                  const res = await claimInvoiceEscrowWithCodeAtomic({
                    invoiceId: escrowCodeModalInvoice.id,
                    invoiceNumber: escrowCodeModalInvoice.invoice_number,
                    codeInput: fullCode,
                    shopId: myShop.id,
                    sellerId: myShop.owner_id,
                    enteredBy: resolvedOwnerId || myShop.owner_id || null,
                  });

                  if (!res.success) {
                    setInvoiceCodeError(res.message);
                    if (res.alreadyClaimed && res.updatedInvoice) {
                      setShopInvoices((prev) =>
                        prev.map((row) =>
                          row.id === res.updatedInvoice!.id ? res.updatedInvoice! : row
                        )
                      );
                    }
                    return;
                  }

                  try {
                    confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
                  } catch {
                    // ignore confetti error
                  }

                  const claimedTarget = escrowCodeModalInvoice;
                  const refreshedInv =
                    (await fetchInvoiceByIdOrNumberFromSupabase({
                      invoiceId: claimedTarget.id,
                      invoiceNumber: claimedTarget.invoice_number,
                    })) || res.updatedInvoice;

                  if (refreshedInv) {
                    setShopInvoices((prev) =>
                      prev.map((row) => (row.id === refreshedInv.id ? refreshedInv : row))
                    );
                  }
                  setEscrowCodeModalInvoice(null);
                  setEscrowDigits(['', '', '', '', '', '']);
                  if (refreshedInv) {
                    setPayExistingInvoiceTarget(null);
                    setPreviewInvoiceTarget({
                      ...refreshedInv,
                      shop_name: refreshedInv.shop_name || myShop.name,
                      shop_phone: refreshedInv.shop_phone || myShop.phone,
                      shop_logo_url: refreshedInv.shop_logo_url || myShop.logo_url || null,
                      shop_location:
                        refreshedInv.shop_location ||
                        [myShop.stall_number, myShop.market_name || myShop.market, myShop.state]
                          .filter(Boolean)
                          .join(', '),
                    });
                    setIsInvoiceModalOpen(true);
                  }
                  showToast(res.message || 'Trade Completed ✓ - Receipt Updated to Completed');
                  await loadMyShop();
                  if (resolvedOwnerId || user?.id) {
                    await fetchUserTransactionsFromSupabase(
                      String(resolvedOwnerId || user?.id),
                      user?.phoneNumber
                    );
                  }
                } finally {
                  setIsClaimingInvoiceCode(false);
                }
              }}
              className="p-4 space-y-4"
            >
              {(() => {
                const modalOpt = normalizeDeliveryOption(
                  escrowCodeModalInvoice.deliveryOption ?? escrowCodeModalInvoice.delivery_type,
                  escrowCodeModalInvoice.delivery_fee
                );
                const modalDeliveryFee =
                  modalOpt === 'naznet_delivery'
                    ? safeAmount(escrowCodeModalInvoice.delivery_fee, 0)
                    : 0;
                const modalBuyerFee = resolveRecordBuyerFee(escrowCodeModalInvoice);
                const modalShopEarnings = Math.max(
                  0,
                  safeAmount(escrowCodeModalInvoice.grand_total, 0) -
                    modalDeliveryFee -
                    modalBuyerFee
                );
                const modalSellerCharge = calculateSellerFee(modalShopEarnings, chargeSettings);
                return (
                  <div className="bg-[#F9F5FF] border border-purple-200 rounded-2xl p-3 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Customer:</span>
                      <span className="font-bold text-slate-900">
                        {escrowCodeModalInvoice.buyer_name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Total Paid by Customer:</span>
                      <span className="font-bold text-slate-900">
                        ₦{escrowCodeModalInvoice.grand_total.toLocaleString('en-NG')}
                      </span>
                    </div>
                    {modalDeliveryFee > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Delivery Fee (to Naznet):</span>
                        <span className="font-bold text-[#7C3AED]">
                          ₦{modalDeliveryFee.toLocaleString('en-NG')}
                        </span>
                      </div>
                    )}
                    {modalBuyerFee > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Buyer Fee (to Naznet):</span>
                        <span className="font-bold text-[#7C3AED]">
                          ₦{modalBuyerFee.toLocaleString('en-NG')}
                        </span>
                      </div>
                    )}
                    <div className="pt-1.5 border-t border-purple-200 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-600 font-semibold">Shop Earnings:</span>
                        <span className="font-bold text-slate-900">
                          ₦{modalShopEarnings.toLocaleString('en-NG')}
                        </span>
                      </div>
                      <div className="flex justify-between text-rose-700 font-semibold">
                        <span>Naznet Charge (Seller):</span>
                        <span className="font-bold">
                          - ₦{modalSellerCharge.sellerFee.toLocaleString('en-NG')}
                        </span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-purple-200 text-xs font-black text-emerald-700">
                        <span>You Will Receive:</span>
                        <span>
                          ₦{modalSellerCharge.netSellerReceives.toLocaleString('en-NG')}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-slate-700 text-center">
                  Ask buyer for their 6-digit release code after delivery
                </label>

                <div
                  className="grid grid-cols-6 gap-2"
                  onPaste={(ev) => {
                    const pasted = ev.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
                    if (pasted.length > 0) {
                      ev.preventDefault();
                      const next = ['', '', '', '', '', ''];
                      for (let i = 0; i < pasted.length; i++) {
                        next[i] = pasted[i];
                      }
                      setEscrowDigits(next);
                      setInvoiceCodeError(null);
                      const focusIdx = Math.min(5, pasted.length);
                      escrowDigitRefs.current[focusIdx]?.focus();
                    }
                  }}
                >
                  {escrowDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => {
                        escrowDigitRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, '').slice(-1);
                        const next = [...escrowDigits];
                        next[idx] = val;
                        setEscrowDigits(next);
                        if (invoiceCodeError) setInvoiceCodeError(null);
                        if (val && idx < 5) {
                          escrowDigitRefs.current[idx + 1]?.focus();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Backspace' && !escrowDigits[idx] && idx > 0) {
                          escrowDigitRefs.current[idx - 1]?.focus();
                        }
                      }}
                      aria-label={`Escrow code digit ${idx + 1}`}
                      className="h-12 text-center text-lg font-mono font-black rounded-xl bg-slate-50 border-2 border-purple-200 focus:border-[#7C3AED] focus:bg-white focus:outline-none text-slate-900"
                    />
                  ))}
                </div>
              </div>

              {invoiceCodeError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{invoiceCodeError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isClaimingInvoiceCode}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:brightness-110 text-white font-black text-xs shadow-lg shadow-purple-700/25 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isClaimingInvoiceCode ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying &amp; Releasing...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Verify &amp; Release Funds</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      <CreateInvoiceModal
        isOpen={isInvoiceModalOpen}
        onClose={() => {
          setIsInvoiceModalOpen(false);
          setPreviewInvoiceTarget(null);
          setPayExistingInvoiceTarget(null);
        }}
        shop={{
          shopId: myShop.id,
          name: myShop.name,
          ownerId: myShop.owner_id,
          logoUrl: myShop.logo_url,
          phone: myShop.phone,
          marketName: myShop.market_name || myShop.market,
          state: myShop.state,
          sellingLocation: myShop.sellingLocation || myShop.selling_location || myShop.state,
          stallNumber: myShop.stall_number || myShop.address,
          category: myShop.category || myShop.business_type || '',
          businessType: myShop.business_type || myShop.category || '',
        }}
        products={products.map((p) => {
          const m = getProductStockMetrics(p);
          return {
            id: p.id,
            name: p.name,
            category: normalizeMarketCategory(p.category, p.name, myShop.business_type || myShop.category),
            subCategory: p.sub_category,
            productType: p.productType || p.product_type || undefined,
            bagWeight: p.bagWeight || p.bag_weight || undefined,
            jerrycanSize: p.jerrycanSize || p.jerrycan_size || undefined,
            brand: p.brand,
            condition: p.condition || 'New',
            cost: Math.round(Number(p.price || 0) * 0.8),
            price: Number(p.old_price || p.price || 0),
            oldPrice: p.old_price,
            discount: Number(p.discount_percent || 0),
            finalPrice: Number(p.price || 0),
            stock: p.unlimited_stock ? 999 : m.availableStock,
            physicalStock: p.unlimited_stock ? 999 : m.stock,
            reservedStock: p.unlimited_stock ? 0 : m.reservedStock,
            unlimitedStock: Boolean(p.unlimited_stock),
            sold: 0,
            rating: 4.9,
            images:
              Array.isArray(p.images) && p.images.length > 0
                ? p.images
                : p.image_url
                ? [p.image_url]
                : [],
            description: p.description || p.name,
            negotiable: Boolean(p.negotiable),
            status: 'active',
            createdAt: new Date().toISOString(),
            merchantId: myShop.id,
            merchantShopName: myShop.name,
          };
        })}
        currentUserId={resolvedOwnerId || myShop.owner_id || null}
        isOwnerViewing={!payExistingInvoiceTarget}
        initialPreviewInvoice={previewInvoiceTarget}
        existingUnpaidInvoice={payExistingInvoiceTarget}
        onNavigateFundWallet={() => navigateTo('fund_wallet')}
        onEscrowPaymentSuccess={async () => {
          await loadMyShop();
        }}
        onInvoiceCreated={(newInv, msg) => {
          setShopInvoices((prev) => [newInv, ...prev.filter((r) => r.id !== newInv.id)]);
          showToast(msg);
        }}
      />

      {/* Seller Confirm Cancel Order Modal */}
      {cancelSellerOrderTarget && (() => {
        const firstModalIt =
          Array.isArray(cancelSellerOrderTarget.items) && cancelSellerOrderTarget.items.length > 0
            ? cancelSellerOrderTarget.items[0]
            : null;
        const modalShortId = String(cancelSellerOrderTarget.id || '').slice(0, 7);
        const modalBuyerName =
          cancelSellerOrderTarget.customer_name ||
          cancelSellerOrderTarget.buyer_name ||
          firstModalIt?.buyer_name ||
          'Buyer';
        const modalAmount = resolveOrderEscrowAmount(cancelSellerOrderTarget);
        const modalAmountFormatted = `₦${modalAmount.toLocaleString('en-NG')}`;
        return (
          <div
            className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => {
              if (!isCancellingSellerOrder) setCancelSellerOrderTarget(null);
            }}
          >
            <div
              className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-4 text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2.5 text-rose-600">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Confirm Cancel Order?</h3>
                  <p className="text-[10px] text-rose-600 font-bold">
                    Escrow Refund &amp; Stock Release
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                Are you sure you want to cancel Order{' '}
                <strong className="text-slate-900">#{modalShortId}</strong> for Buyer{' '}
                <strong className="text-slate-900">{modalBuyerName}</strong>{' '}
                <strong className="text-slate-900">{modalAmountFormatted}</strong>? The{' '}
                <strong className="text-slate-900">{modalAmountFormatted}</strong> escrow money will be
                refunded back to Buyer, and stock will be released.
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={isCancellingSellerOrder}
                  onClick={() => setCancelSellerOrderTarget(null)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer disabled:opacity-50 transition"
                >
                  Cancel - Go Back
                </button>
                <button
                  type="button"
                  disabled={isCancellingSellerOrder}
                  onClick={handleConfirmSellerCancelOrder}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black cursor-pointer disabled:opacity-50 transition shadow-sm"
                >
                  {isCancellingSellerOrder ? 'Cancelling...' : 'Confirm Cancel'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Shop Open / Close Confirmation Modal */}
      {shopStatusConfirmAction && myShop && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                    shopStatusConfirmAction === 'close'
                      ? 'bg-rose-100 text-rose-600'
                      : 'bg-emerald-100 text-emerald-600'
                  }`}
                >
                  {shopStatusConfirmAction === 'close' ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )}
                </div>
                <h3 className="text-sm font-black text-slate-900">
                  {shopStatusConfirmAction === 'close' ? 'Close Shop?' : 'Open Shop?'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isTogglingShopStatus}
                onClick={() => setShopStatusConfirmAction(null)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {shopStatusConfirmAction === 'close' ? (
              <>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Close Shop? Your products will be hidden from Market until you open again. Pending orders will still be processed.
                </p>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 block">
                    Reason (optional)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {SHOP_CLOSE_REASONS.map((reasonOpt) => {
                      const isSel = closeShopReason === reasonOpt;
                      return (
                        <button
                          key={reasonOpt}
                          type="button"
                          onClick={() => setCloseShopReason(isSel ? '' : reasonOpt)}
                          className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold border transition cursor-pointer ${
                            isSel
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-rose-300'
                          }`}
                        >
                          {reasonOpt}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={closeShopReason}
                    onChange={(e) => setCloseShopReason(e.target.value)}
                    placeholder="Or type a short reason (optional)..."
                    maxLength={120}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed">
                Open Shop? Your products will appear in Market again.
              </p>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isTogglingShopStatus}
                onClick={() => setShopStatusConfirmAction(null)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer disabled:opacity-50 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isTogglingShopStatus}
                onClick={handleConfirmShopOpenClose}
                className={`flex-1 py-2.5 px-3 rounded-xl text-white font-black text-xs cursor-pointer disabled:opacity-50 transition shadow-sm ${
                  shopStatusConfirmAction === 'close'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {isTogglingShopStatus
                  ? 'Saving...'
                  : shopStatusConfirmAction === 'close'
                  ? 'Yes, Close Shop'
                  : 'Yes, Open Shop'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* My Shop QR Code Modal */}
      {myShop && (
        <MyShopQrModal
          isOpen={isShopQrModalOpen}
          onClose={() => setIsShopQrModalOpen(false)}
          shop={{
            shopId: myShop.id,
            shopName: myShop.name,
            logoUrl: editLogoUrl || myShop.logo_url || null,
            marketName: editMarketName || myShop.market_name || myShop.market || null,
            state: editState || myShop.state || null,
            phone: editPhone || myShop.phone || null,
          }}
          onNotify={showToast}
        />
      )}

      <BottomNav />
    </div>
  );
};
