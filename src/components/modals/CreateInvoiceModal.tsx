import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Plus,
  Minus,
  Lock,
  Printer,
  Download,
  MessageCircle,
  ShieldCheck,
  CheckCircle2,
  Loader2,
  Copy,
  AlertCircle,
  Wallet,
  Check,
  Truck,
  MapPin,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import { MarketProduct } from '../../utils/marketStorage';
import {
  ShopInvoice,
  InvoiceLineItem,
  generateNextInvoiceNumber,
  createInvoiceInSupabase,
  fetchInvoiceByIdOrNumberFromSupabase,
  buildInvoiceWhatsAppUrl,
  buildEscrowCodeWhatsAppUrl,
  downloadInvoiceReceiptImage,
  fetchLiveShopDetailsForInvoice,
  isValidShopImageUrl,
  payInvoiceWithMainWalletEscrow,
  formatNaira,
} from '../../lib/shopInvoices';
import {
  safeAmount,
  safeQuantity,
  isValidUuid,
  isSamePhone,
  normalizePhoneDigits,
  SELF_INVOICE_ERROR_MESSAGE,
} from '../../lib/ordersEscrow';
import {
  checkLiveProductsStockAvailability,
  buildOversellErrorMessage,
} from '../../lib/shopInventory';
import { isCancelledOrderStatus } from '../../lib/shopWallet';
import { getCategoryPlaceholderImage } from '../../data/productCategories';
import { getThumbnailUrl } from '../../lib/imageOptimization';
import { NIGERIA_STATES_ALL } from '../../data/nigeriaDirectoryCatalog';
import {
  resolveShopSellingLocation,
  resolveNigeriaStateFromSellingLocation,
} from '../../lib/sellingLocation';
import { mergeProductWithSupplement } from '../../lib/nigeriaDirectory';
import {
  DeliveryChargeRates,
  DeliveryScope,
  InvoiceDeliveryOption,
  DELIVERY_OPTION_LABELS,
  DELIVERY_OPTION_SHORT_LABELS,
  DELIVERY_SETTINGS_UPDATED_EVENT,
  PICKUP_RECEIPT_NOTICE,
  calculateNaznetDeliveryBreakdown,
  fetchDeliveryChargeRatesFromPocketBase,
  formatDeliveryScopeLabel,
  getCachedDeliveryChargeRates,
  getDefaultProductTypeForCategory,
  getProductTypesForShopCategory,
  isNaznetDeliveryAvailableForState,
  normalizeDeliveryOption,
  resolveDeliveryScope,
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
import { resolveMerchantRegistrationCategory } from '../../lib/businessCategories';

export interface CreateInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  shop: {
    shopId: string;
    name: string;
    ownerId?: string | null;
    logoUrl?: string | null;
    phone?: string | null;
    marketName?: string | null;
    state?: string | null;
    sellingLocation?: string | null;
    stallNumber?: string | null;
    category?: string | null;
    businessType?: string | null;
  };
  products: MarketProduct[];
  currentUserId?: string | null;
  isOwnerViewing: boolean;
  defaultBuyerName?: string;
  defaultBuyerPhone?: string;
  initialPreviewInvoice?: ShopInvoice | null;
  existingUnpaidInvoice?: ShopInvoice | null;
  onNavigateFundWallet?: () => void;
  onEscrowPaymentSuccess?: (invoice: ShopInvoice) => void;
  onInvoiceCreated?: (invoice: ShopInvoice, toastMsg: string) => void;
}

export const CreateInvoiceModal: React.FC<CreateInvoiceModalProps> = ({
  isOpen,
  onClose,
  shop,
  products,
  currentUserId,
  isOwnerViewing,
  defaultBuyerName = '',
  defaultBuyerPhone = '',
  initialPreviewInvoice = null,
  existingUnpaidInvoice = null,
  onNavigateFundWallet,
  onEscrowPaymentSuccess,
  onInvoiceCreated,
}) => {
  const { user, currentScreen, navigateTo, fetchSupabaseUserData, fetchUserTransactionsFromSupabase } = useApp();
  const [invoiceNumber, setInvoiceNumber] = useState('INV-2026-SHP-001');
  const [buyerName, setBuyerName] = useState(defaultBuyerName);
  const [buyerPhone, setBuyerPhone] = useState(defaultBuyerPhone);
  const [buyerAddress, setBuyerAddress] = useState('');
  const [customerState, setCustomerState] = useState<string>(() =>
    resolveNigeriaStateFromSellingLocation(
      shop.sellingLocation || shop.state || resolveShopSellingLocation({ id: shop.shopId, owner_id: shop.ownerId }),
      'Kano'
    )
  );
  const [liveShopSellingLocation, setLiveShopSellingLocation] = useState<string>('');
  const [liveShopPhysicalState, setLiveShopPhysicalState] = useState<string>('');
  const [liveShopCategory, setLiveShopCategory] = useState<string>('');
  const [deliveryRates, setDeliveryRates] = useState<DeliveryChargeRates>(() =>
    getCachedDeliveryChargeRates()
  );

  // Section 2: Compact Added Line Items List (max 20) + Add New Item Form
  const [addedItems, setAddedItems] = useState<InvoiceLineItem[]>([]);
  const [draftProductId, setDraftProductId] = useState<string | number | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftRate, setDraftRate] = useState('');
  const [draftUnit, setDraftUnit] = useState('');
  const [draftProductType, setDraftProductType] = useState('');
  const [draftBagWeight, setDraftBagWeight] = useState('');
  const [draftJerrycanSize, setDraftJerrycanSize] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftImage, setDraftImage] = useState<string | null>(null);
  const [draftStock, setDraftStock] = useState<number | null>(null);
  const [draftUnlimited, setDraftUnlimited] = useState(true);
  const [draftIsCustom, setDraftIsCustom] = useState(false);
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);
  const [itemAddedToast, setItemAddedToast] = useState(false);

  // 3 Delivery Options: naznet_delivery | pickup | shop_rider
  const [deliveryOption, setDeliveryOption] = useState<InvoiceDeliveryOption>('pickup');

  const [discountInput, setDiscountInput] = useState('');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const paymentMethod = 'escrow' as const;
  const [note, setNote] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRejectingInvoice, setIsRejectingInvoice] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<ShopInvoice | null>(
    initialPreviewInvoice
  );
  const [createdBannerText, setCreatedBannerText] = useState<string | null>(null);
  const [escrowPaidSummary, setEscrowPaidSummary] = useState<{
    amount: number;
    escrowCode: string;
  } | null>(null);
  const [insufficientWalletModal, setInsufficientWalletModal] = useState<{
    currentBalance: number;
    neededAmount: number;
  } | null>(null);
  const [escrowCodeCopied, setEscrowCodeCopied] = useState(false);
  const [liveShopMeta, setLiveShopMeta] = useState<{
    id?: string;
    ownerId?: string | null;
    name?: string;
    phone?: string;
    logoUrl: string | null;
    ownerName?: string | null;
    ownerPhotoUrl?: string | null;
    cacCertificateUrl?: string | null;
    cacVerified?: boolean;
    location?: string;
  } | null>(null);
  const [logoImgError, setLogoImgError] = useState(false);
  const [isDownloadingReceipt, setIsDownloadingReceipt] = useState(false);

  const resolvedShopSellingLocation = useMemo(() => {
    return (
      liveShopSellingLocation ||
      resolveShopSellingLocation(
        {
          id: shop.shopId,
          owner_id: shop.ownerId,
          sellingLocation: shop.sellingLocation,
        },
        shop.state || ''
      ) ||
      shop.state ||
      ''
    );
  }, [liveShopSellingLocation, shop.shopId, shop.ownerId, shop.sellingLocation, shop.state]);

  const resolvedShopPhysicalState = useMemo(() => {
    const rawState = liveShopPhysicalState || shop.state || '';
    if (rawState) {
      return resolveNigeriaStateFromSellingLocation(rawState, rawState);
    }
    return resolveNigeriaStateFromSellingLocation(resolvedShopSellingLocation, '');
  }, [liveShopPhysicalState, shop.state, resolvedShopSellingLocation]);

  const resolvedShopCategory = useMemo(() => {
    const direct = String(
      shop.businessType || shop.category || liveShopCategory || ''
    ).trim();
    if (direct && direct.toLowerCase() !== 'general') return direct;
    const fromHelper = resolveMerchantRegistrationCategory({
      id: shop.shopId,
      owner_id: shop.ownerId,
      business_type: shop.businessType,
      category: shop.category,
    });
    if (fromHelper) return fromHelper;
    const firstProdCat = String(products[0]?.category || '').trim();
    return firstProdCat || 'General Merchandise';
  }, [shop.businessType, shop.category, shop.shopId, shop.ownerId, liveShopCategory, products]);

  const allowedProductTypes = useMemo(
    () => getProductTypesForShopCategory(resolvedShopCategory),
    [resolvedShopCategory]
  );

  const deliveryScope: DeliveryScope = useMemo(
    () => resolveDeliveryScope(resolvedShopPhysicalState, customerState),
    [resolvedShopPhysicalState, customerState]
  );
  const deliveryScopeLabel = formatDeliveryScopeLabel(deliveryScope);

  const naznetDeliveryAllowed = useMemo(() => {
    return isNaznetDeliveryAvailableForState(
      resolvedShopSellingLocation,
      customerState,
      resolvedShopPhysicalState || shop.state
    );
  }, [resolvedShopSellingLocation, customerState, resolvedShopPhysicalState, shop.state]);

  const [chargeSettings, setChargeSettings] = useState<TransactionChargeSettings>(() =>
    getCachedTransactionChargeSettings()
  );

  useEffect(() => {
    let active = true;
    fetchTransactionChargeSettings().then((res) => {
      if (active) setChargeSettings(res.settings);
    });
    const onChargesUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail) {
        setChargeSettings(detail);
      } else {
        setChargeSettings(getCachedTransactionChargeSettings());
      }
    };
    window.addEventListener(TRANSACTION_CHARGES_UPDATED_EVENT, onChargesUpdated);
    return () => {
      active = false;
      window.removeEventListener(TRANSACTION_CHARGES_UPDATED_EVENT, onChargesUpdated);
    };
  }, [isOpen]);

  const shopLocationText = useMemo(
    () =>
      [shop.stallNumber, shop.marketName, shop.state].filter(Boolean).join(', ') ||
      'Naznet Verified Market',
    [shop.stallNumber, shop.marketName, shop.state]
  );

  const clearAddItemForm = () => {
    setDraftProductId(null);
    setDraftName('');
    setDraftQty('1');
    setDraftRate('');
    setDraftUnit('');
    setDraftProductType('');
    setDraftBagWeight('');
    setDraftJerrycanSize('');
    setDraftDesc('');
    setDraftImage(null);
    setDraftStock(null);
    setDraftUnlimited(true);
    setDraftIsCustom(false);
    setProductDropdownOpen(false);
  };

  // Initialize / reset on open (and clear stale preview on close)
  useEffect(() => {
    if (!isOpen) {
      setPreviewInvoice(null);
      return;
    }
    setFormError(null);
    setCreatedBannerText(null);
    setEscrowPaidSummary(null);
    setInsufficientWalletModal(null);
    setEscrowCodeCopied(false);
    setItemAddedToast(false);

    if (initialPreviewInvoice) {
      setPreviewInvoice(initialPreviewInvoice);
      fetchInvoiceByIdOrNumberFromSupabase({
        invoiceId: initialPreviewInvoice.id,
        invoiceNumber: initialPreviewInvoice.invoice_number,
      }).then((fresh) => {
        if (fresh) {
          setPreviewInvoice(fresh);
        }
      });
      return;
    }

    if (existingUnpaidInvoice) {
      setPreviewInvoice(null);
      setInvoiceNumber(existingUnpaidInvoice.invoice_number || 'INV-2026-SHP-001');
      setBuyerName(existingUnpaidInvoice.buyer_name || defaultBuyerName || '');
      setBuyerPhone(existingUnpaidInvoice.buyer_phone || defaultBuyerPhone || '');
      setBuyerAddress(existingUnpaidInvoice.buyer_address || '');
      if (existingUnpaidInvoice.customer_state) {
        setCustomerState(existingUnpaidInvoice.customer_state);
      }
      setAddedItems(Array.isArray(existingUnpaidInvoice.items) ? existingUnpaidInvoice.items : []);
      clearAddItemForm();
      setDeliveryOption(
        normalizeDeliveryOption(
          existingUnpaidInvoice.deliveryOption ?? existingUnpaidInvoice.delivery_type,
          existingUnpaidInvoice.delivery_fee
        )
      );
      setDiscountInput(
        existingUnpaidInvoice.discount > 0 ? String(existingUnpaidInvoice.discount) : ''
      );
      setAmountPaidInput(
        existingUnpaidInvoice.amount_paid > 0 ? String(existingUnpaidInvoice.amount_paid) : ''
      );
      setNote(existingUnpaidInvoice.note || '');
      return;
    }

    setPreviewInvoice(null);
    setBuyerName(!isOwnerViewing ? defaultBuyerName : '');
    setBuyerPhone(!isOwnerViewing ? defaultBuyerPhone : '');
    setBuyerAddress('');
    setCustomerState(
      resolveNigeriaStateFromSellingLocation(
        shop.sellingLocation ||
          shop.state ||
          resolveShopSellingLocation({ id: shop.shopId, owner_id: shop.ownerId }),
        'Kano'
      )
    );
    setAddedItems([]);
    clearAddItemForm();
    setDeliveryOption('pickup');
    setDiscountInput('');
    setAmountPaidInput('');
    setNote('');

    generateNextInvoiceNumber(shop.shopId, shop.name).then((num) => {
      setInvoiceNumber(num);
    });
  }, [
    isOpen,
    initialPreviewInvoice,
    existingUnpaidInvoice,
    shop.shopId,
    shop.name,
    shop.state,
    shop.sellingLocation,
    shop.ownerId,
    isOwnerViewing,
    defaultBuyerName,
    defaultBuyerPhone,
  ]);

  // Load Admin's Delivery Charges Settings & live shop sellingLocation from PocketBase
  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    fetchDeliveryChargeRatesFromPocketBase().then((res) => {
      if (active) setDeliveryRates(res.rates);
    });

    const handleRatesUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<DeliveryChargeRates>).detail;
      if (detail) {
        setDeliveryRates(detail);
      } else {
        setDeliveryRates(getCachedDeliveryChargeRates());
      }
    };
    window.addEventListener(DELIVERY_SETTINGS_UPDATED_EVENT, handleRatesUpdated);

    const targetShopId = previewInvoice?.shop_id || shop.shopId;
    if (targetShopId) {
      supabase
        .from('shops')
        .select('id, state, category, business_type, description, sellingLocation, selling_location')
        .eq('id', targetShopId)
        .maybeSingle()
        .then(({ data }) => {
          if (!active || !data) return;
          if (data.state) setLiveShopPhysicalState(String(data.state).trim());
          const loc = resolveShopSellingLocation(data, data.state || shop.state || '');
          if (loc) setLiveShopSellingLocation(loc);
          const resolvedCat = resolveMerchantRegistrationCategory(data);
          if (resolvedCat) setLiveShopCategory(resolvedCat);
        })
        .catch(() => {});

      supabase
        .from('directory_businesses')
        .select('business_type, state, sellingLocation, selling_location')
        .eq('shop_id', targetShopId)
        .maybeSingle()
        .then(({ data }) => {
          if (!active || !data) return;
          if (data.business_type) setLiveShopCategory(String(data.business_type).trim());
          if (data.state) setLiveShopPhysicalState((prev) => prev || String(data.state).trim());
          const dirLoc = String(data.sellingLocation || data.selling_location || '').trim();
          if (dirLoc) setLiveShopSellingLocation((prev) => prev || dirLoc);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.removeEventListener(DELIVERY_SETTINGS_UPDATED_EVENT, handleRatesUpdated);
    };
  }, [isOpen, previewInvoice?.shop_id, shop.shopId, shop.state]);

  // Auto-switch off Naznet Delivery if customer changes state to a state where shop doesn't deliver
  useEffect(() => {
    if (deliveryOption === 'naznet_delivery' && !naznetDeliveryAllowed) {
      setDeliveryOption('pickup');
    }
  }, [deliveryOption, naznetDeliveryAllowed]);

  // Live refresh + Supabase Realtime subscription on open Preview Invoice
  useEffect(() => {
    const targetId = previewInvoice?.id || null;
    const targetNumber = previewInvoice?.invoice_number || null;
    if (!isOpen || (!targetId && !targetNumber)) return;
    let cancelled = false;

    const refreshPreviewFromDb = async () => {
      const latest = await fetchInvoiceByIdOrNumberFromSupabase({
        invoiceId: targetId,
        invoiceNumber: targetNumber,
      });
      if (!cancelled && latest) {
        setPreviewInvoice(latest);
      }
    };

    refreshPreviewFromDb();

    const onLocalInvoiceUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<ShopInvoice>).detail;
      if (
        detail &&
        ((targetId && detail.id === targetId) ||
          (targetNumber && detail.invoice_number === targetNumber))
      ) {
        refreshPreviewFromDb();
      }
    };
    window.addEventListener('naznet_invoice_updated', onLocalInvoiceUpdated);

    const channelName = `invoice-live-${targetId || targetNumber}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        targetId && isValidUuid(targetId)
          ? {
              event: 'UPDATE',
              schema: 'public',
              table: 'invoices',
              filter: `id=eq.${targetId}`,
            }
          : {
              event: 'UPDATE',
              schema: 'public',
              table: 'invoices',
            },
        (payload: any) => {
          const rowNum = payload?.new?.invoice_number;
          const rowId = payload?.new?.id;
          if (
            (targetId && rowId === targetId) ||
            (targetNumber && rowNum === targetNumber)
          ) {
            refreshPreviewFromDb();
          }
        }
      )
      .on(
        'postgres_changes',
        targetId && isValidUuid(targetId)
          ? {
              event: 'UPDATE',
              schema: 'public',
              table: 'orders',
              filter: `id=eq.${targetId}`,
            }
          : {
              event: 'UPDATE',
              schema: 'public',
              table: 'orders',
            },
        (payload: any) => {
          const rowId = payload?.new?.id;
          const rowOrdNum = payload?.new?.order_number;
          if (
            (targetId && rowId === targetId) ||
            (targetNumber &&
              (rowOrdNum === targetNumber || `INV-${rowOrdNum}` === targetNumber))
          ) {
            refreshPreviewFromDb();
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      window.removeEventListener('naznet_invoice_updated', onLocalInvoiceUpdated);
      supabase.removeChannel(channel);
    };
  }, [isOpen, previewInvoice?.id, previewInvoice?.invoice_number]);

  // Fetch live shop details (name, phone, logo_url) from public.shops whenever Receipt or Modal opens
  useEffect(() => {
    if (!isOpen) {
      setLiveShopMeta(null);
      setLogoImgError(false);
      return;
    }

    let cancelled = false;
    const targetShopId = previewInvoice?.shop_id || shop.shopId || null;
    const targetSellerId = previewInvoice?.seller_id || shop.ownerId || null;
    const targetShopName = previewInvoice?.shop_name || shop.name || null;

    fetchLiveShopDetailsForInvoice({
      shopId: targetShopId,
      sellerId: targetSellerId,
      shopName: targetShopName,
    }).then((meta) => {
      if (cancelled || !meta) return;
      setLiveShopMeta(meta);
      setLogoImgError(false);
      if (previewInvoice) {
        console.log('Receipt Shop Logo:', meta.logoUrl || previewInvoice.shop_logo_url || shop.logoUrl || null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    previewInvoice?.id,
    previewInvoice?.shop_id,
    previewInvoice?.seller_id,
    previewInvoice?.shop_name,
    shop.shopId,
    shop.ownerId,
    shop.name,
  ]);

  const matchingShopProducts = useMemo(() => {
    const q = draftName.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.size || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
    );
  }, [products, draftName]);

  const getRealShopProduct = (
    prodId: string | number | null | undefined
  ): MarketProduct | undefined => {
    if (prodId === null || prodId === undefined) return undefined;
    return products.find((p) => String(p.id) === String(prodId));
  };

  // Rate & Description Lock Rules:
  // - Shop products: ALWAYS locked (read-only) to DB product price & description (neither Buyer nor Seller can edit in Invoice).
  // - Custom Service (not in Shop): ONLY Seller can set Rate & Description ONCE when creating it; Buyer can NEVER edit Rate or Description.
  const isDraftShopProduct = draftProductId !== null && !draftIsCustom;
  const canEditDraftRate = Boolean(isOwnerViewing) && draftIsCustom && draftProductId === null;
  const canEditDraftDesc = Boolean(isOwnerViewing) && draftIsCustom && draftProductId === null;

  const draftQtyNum = useMemo(() => {
    const parsed = Number(draftQty);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [draftQty]);

  const draftRateNum = useMemo(() => {
    const lockedProd = getRealShopProduct(draftProductId);
    if (lockedProd) {
      const realPrice = Number(lockedProd.finalPrice ?? lockedProd.price);
      if (Number.isFinite(realPrice) && realPrice > 0) return realPrice;
    }
    const parsed = Number(draftRate);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [draftProductId, draftRate, products]);

  const activeDraftSubtotal = useMemo(() => {
    if (!draftName.trim() || draftQtyNum <= 0 || draftRateNum <= 0) return 0;
    return Number((draftQtyNum * draftRateNum).toFixed(2));
  }, [draftName, draftQtyNum, draftRateNum]);

  const balanceStockAfter =
    draftStock !== null && !draftUnlimited ? draftStock - draftQtyNum : null;
  const isOverStock = balanceStockAfter !== null && balanceStockAfter < 0;

  const addedItemsSubtotal = useMemo(() => {
    return addedItems.reduce((sum, it) => {
      const q = Number(it.qty) || 0;
      const lockedProd = getRealShopProduct(it.productId);
      const r =
        lockedProd && Number(lockedProd.finalPrice ?? lockedProd.price) > 0
          ? Number(lockedProd.finalPrice ?? lockedProd.price)
          : Number(it.rate) || 0;
      return sum + Number((q * r).toFixed(2));
    }, 0);
  }, [addedItems, products]);

  // Live Subtotal ALWAYS includes both added items AND any currently selected draft item (never ₦0 when Qty > 0 & Rate > 0)
  const subtotal = Number((addedItemsSubtotal + activeDraftSubtotal).toFixed(2));

  const discountAmount = useMemo(() => {
    const raw = Math.max(0, Number(discountInput) || 0);
    return Math.min(subtotal, raw);
  }, [discountInput, subtotal]);

  // Items currently active in the invoice (added items + active draft item) for live per-item Naznet delivery calculation
  const itemsForDeliveryCalc = useMemo(() => {
    const list = addedItems.map((it) => {
      const lockedProd = getRealShopProduct(it.productId);
      const enrichedProd = lockedProd ? mergeProductWithSupplement(lockedProd) : undefined;
      const itemCat = enrichedProd?.category || resolvedShopCategory;
      const sanitizedType =
        sanitizeProductTypeForCategory(
          it.productType || enrichedProd?.productType || it.unit,
          itemCat
        ) ||
        it.productType ||
        enrichedProd?.productType ||
        undefined;
      return {
        name: it.name,
        qty: Math.max(1, Number(it.qty) || 1),
        productType: sanitizedType,
        bagWeight: it.bagWeight || enrichedProd?.bagWeight || enrichedProd?.size || undefined,
        unit: it.unit || undefined,
        category: itemCat,
      };
    });
    if (draftName.trim() && draftQtyNum > 0 && draftRateNum > 0) {
      const lockedDraft = getRealShopProduct(draftProductId);
      const enrichedDraft = lockedDraft ? mergeProductWithSupplement(lockedDraft) : undefined;
      const draftCat = enrichedDraft?.category || resolvedShopCategory;
      const sanitizedDraftType =
        sanitizeProductTypeForCategory(
          draftProductType || enrichedDraft?.productType || draftUnit,
          draftCat
        ) ||
        draftProductType ||
        enrichedDraft?.productType ||
        undefined;
      list.push({
        name: draftName.trim(),
        qty: Math.max(1, draftQtyNum),
        productType: sanitizedDraftType,
        bagWeight: draftBagWeight || enrichedDraft?.bagWeight || enrichedDraft?.size || undefined,
        unit: draftUnit || undefined,
        category: draftCat,
      });
    }
    return list;
  }, [
    addedItems,
    draftName,
    draftQtyNum,
    draftRateNum,
    draftProductId,
    draftProductType,
    draftBagWeight,
    draftUnit,
    products,
    resolvedShopCategory,
  ]);

  const naznetDeliveryBreakdown = useMemo(
    () => calculateNaznetDeliveryBreakdown(itemsForDeliveryCalc, deliveryRates, deliveryScope),
    [itemsForDeliveryCalc, deliveryRates, deliveryScope]
  );

  const effectiveDeliveryFee =
    deliveryOption === 'naznet_delivery' && naznetDeliveryAllowed
      ? naznetDeliveryBreakdown.totalFee
      : 0;
  const effectiveBuyerFee = subtotal > 0 ? Math.max(0, Number(chargeSettings.buyerFee || 0)) : 0;

  const grandTotal = Number(
    Math.max(0, subtotal - discountAmount + effectiveDeliveryFee + effectiveBuyerFee).toFixed(2)
  );
  const amountPaid = Math.max(0, Number(amountPaidInput) || 0);
  const balanceDue = Number(Math.max(0, grandTotal - amountPaid).toFixed(2));

  const getAddedQtyForProduct = (
    prodId: string | number | null | undefined,
    excludeItemId?: string
  ): number => {
    if (prodId === null || prodId === undefined) return 0;
    return addedItems.reduce((sum, it) => {
      if (excludeItemId && it.id === excludeItemId) return sum;
      if (it.productId !== null && it.productId !== undefined && String(it.productId) === String(prodId)) {
        return sum + Math.max(0, Number(it.qty) || 0);
      }
      return sum;
    }, 0);
  };

  const handleSelectShopProduct = (rawProd: MarketProduct) => {
    const prod = mergeProductWithSupplement(rawProd);
    const isUnlim = Boolean(prod.unlimitedStock || prod.isService);
    const availStock = Math.max(0, Math.round(Number(prod.stock ?? 0)));
    if (!isUnlim && availStock <= 0) {
      setFormError(`"${prod.name}" is Out of Stock.`);
      setProductDropdownOpen(false);
      return;
    }

    const rawPrice = Number(prod.finalPrice ?? prod.price);
    const priceVal = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0;
    const thumb =
      Array.isArray(prod.images) && prod.images.length > 0
        ? prod.images[0]
        : getCategoryPlaceholderImage(prod.category);
    const autoDesc =
      (prod.description && prod.description.trim()) ||
      [prod.bagWeight || prod.jerrycanSize || prod.size, prod.color].filter(Boolean).join(' ') ||
      prod.name;

    setDraftProductId(prod.id);
    setDraftName(prod.name);
    setDraftRate(priceVal > 0 ? String(priceVal) : '0');
    if (!draftQty || Number(draftQty) <= 0) {
      setDraftQty('1');
    } else if (!isUnlim && Number(draftQty) > availStock) {
      setDraftQty(String(availStock));
    }
    const prodCat = prod.category || resolvedShopCategory;
    const validType =
      sanitizeProductTypeForCategory(prod.productType, prodCat) ||
      getDefaultProductTypeForCategory(prodCat);
    setDraftDesc(autoDesc);
    setDraftUnit(validType);
    setDraftProductType(validType);
    setDraftBagWeight(validType === 'Bag' ? prod.bagWeight || '' : '');
    setDraftJerrycanSize(validType === 'Plastic Jerrycan' ? prod.jerrycanSize || '' : '');
    setDraftImage(thumb);
    setDraftStock(availStock);
    setDraftUnlimited(isUnlim);
    setDraftIsCustom(false);
    setProductDropdownOpen(false);
    if (formError) setFormError(null);
  };

  const handleSelectCustomProduct = () => {
    if (!isOwnerViewing) return;
    const typed = draftName.trim();
    if (!typed) return;
    const defaultType = getDefaultProductTypeForCategory(resolvedShopCategory);
    setDraftProductId(null);
    setDraftName(typed);
    setDraftStock(null);
    setDraftUnlimited(true);
    setDraftIsCustom(true);
    if (!draftQty || Number(draftQty) <= 0) setDraftQty('1');
    if (!draftProductType || !allowedProductTypes.includes(draftProductType)) {
      setDraftProductType(defaultType);
      setDraftUnit(defaultType);
    }
    setProductDropdownOpen(false);
    if (formError) setFormError(null);
  };

  const handleAddItem = () => {
    const cleanName = draftName.trim();
    if (!cleanName) {
      setFormError('Select a product from the shop first.');
      return;
    }
    if (!isOwnerViewing && !draftProductId) {
      setFormError('Please select a product from this shop list.');
      return;
    }
    if (addedItems.length >= 20) {
      setFormError('Maximum 20 items allowed per invoice.');
      return;
    }
    const rawLockedProd = getRealShopProduct(draftProductId);
    const lockedProd = rawLockedProd ? mergeProductWithSupplement(rawLockedProd) : undefined;
    const qty = safeQuantity(draftQtyNum, 1);

    // Prevent overselling / adding Out of Stock items (uses available_stock = stock - reserved_stock)
    if (lockedProd && !lockedProd.unlimitedStock && !lockedProd.isService) {
      const availStock = Math.max(0, Math.round(Number(lockedProd.stock ?? 0)));
      const reservedStock = Math.max(0, Math.round(Number(lockedProd.reservedStock ?? 0)));
      const alreadyAdded = getAddedQtyForProduct(lockedProd.id);
      const totalRequested = alreadyAdded + qty;
      if (availStock <= 0 || totalRequested > availStock) {
        setFormError(
          buildOversellErrorMessage(lockedProd.name, availStock, reservedStock, totalRequested)
        );
        return;
      }
    }

    const rate = lockedProd
      ? Math.max(0, Number(lockedProd.finalPrice ?? lockedProd.price) || 0)
      : Math.max(0, draftRateNum);
    if (rate <= 0) {
      setFormError('Item price must be greater than ₦0.');
      return;
    }
    const total = Number((qty * rate).toFixed(2));
    const resolvedDesc = lockedProd
      ? (lockedProd.description && lockedProd.description.trim()) ||
        [lockedProd.bagWeight || lockedProd.jerrycanSize || lockedProd.size, lockedProd.color]
          .filter(Boolean)
          .join(' ') ||
        draftDesc.trim()
      : draftDesc.trim();

    const newItem: InvoiceLineItem = {
      id: `item_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      productId: lockedProd ? lockedProd.id : draftProductId,
      name: lockedProd ? lockedProd.name : cleanName,
      unit: draftUnit.trim() || lockedProd?.productType || 'Pcs',
      productType: lockedProd?.productType || draftProductType || draftUnit.trim() || undefined,
      bagWeight: lockedProd?.bagWeight || draftBagWeight || undefined,
      jerrycanSize: lockedProd?.jerrycanSize || draftJerrycanSize || undefined,
      description: resolvedDesc,
      image: draftImage,
      qty,
      rate,
      total,
      isCustom: !lockedProd && (draftIsCustom || !draftProductId),
    };

    setAddedItems((prev) => [...prev, newItem]);
    setFormError(null);
    clearAddItemForm();
    setItemAddedToast(true);
    setTimeout(() => setItemAddedToast(false), 1800);
  };

  const handleAdjustAddedItemQty = (itemId: string, nextQtyRaw: number) => {
    const nextQty = Math.max(1, Math.round(Number(nextQtyRaw) || 1));
    const targetItem = addedItems.find((it) => it.id === itemId);
    if (targetItem) {
      const lockedProd = getRealShopProduct(targetItem.productId);
      if (lockedProd && !lockedProd.unlimitedStock && !lockedProd.isService) {
        const availStock = Math.max(0, Math.round(Number(lockedProd.stock ?? 0)));
        const reservedStock = Math.max(0, Math.round(Number(lockedProd.reservedStock ?? 0)));
        const otherQty = getAddedQtyForProduct(lockedProd.id, itemId);
        const totalRequested = otherQty + nextQty;
        if (availStock <= 0 || totalRequested > availStock) {
          setFormError(
            buildOversellErrorMessage(lockedProd.name, availStock, reservedStock, totalRequested)
          );
          return;
        }
      }
    }

    setFormError(null);
    setAddedItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const lockedProd = getRealShopProduct(it.productId);
        const realRate =
          lockedProd && Number(lockedProd.finalPrice ?? lockedProd.price) > 0
            ? Number(lockedProd.finalPrice ?? lockedProd.price)
            : Number(it.rate) || 0;
        return {
          ...it,
          qty: nextQty,
          rate: realRate,
          total: Number((nextQty * realRate).toFixed(2)),
        };
      })
    );
  };

  const handleRemoveAddedItem = (itemId: string) => {
    setAddedItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  const handleRejectExistingInvoice = async () => {
    if (!existingUnpaidInvoice || isRejectingInvoice) return;
    setIsRejectingInvoice(true);
    setFormError(null);
    try {
      if (isValidUuid(existingUnpaidInvoice.id)) {
        await supabase
          .from('invoices')
          .update({ status: 'rejected' })
          .eq('id', existingUnpaidInvoice.id);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('naznet_invoice_updated', {
            detail: { ...existingUnpaidInvoice, status: 'rejected' },
          })
        );
      }
      onClose();
    } catch {
      onClose();
    } finally {
      setIsRejectingInvoice(false);
    }
  };

  const handleSubmit = async (submitMode: 'buy' | 'draft') => {
    setFormError(null);

    if (!buyerName.trim() || !buyerPhone.trim()) {
      setFormError('Fill Buyer Name & Phone');
      return;
    }

    // SELF-INVOICE CHECK: Seller / Shop Owner MUST NOT create or pay an invoice for themselves
    const resolvedSellerOwnerId = String(
      liveShopMeta?.ownerId || shop.ownerId || ''
    ).trim();
    const resolvedLoggedInUserId = String(
      currentUserId || (user?.id ? String(user.id) : '') || ''
    ).trim();
    const sellerCandidatePhones = [
      shop.phone,
      liveShopMeta?.phone,
      ...(isOwnerViewing ? [user?.phoneNumber, defaultBuyerPhone] : []),
    ].filter(Boolean) as string[];

    if (sellerCandidatePhones.some((sp) => isSamePhone(buyerPhone.trim(), sp))) {
      setFormError(SELF_INVOICE_ERROR_MESSAGE);
      return;
    }

    const viewerIsShopOwner =
      isOwnerViewing ||
      Boolean(
        resolvedSellerOwnerId &&
          resolvedLoggedInUserId &&
          resolvedSellerOwnerId === resolvedLoggedInUserId
      );

    // Shop owner cannot tap "Create Invoice & Buy Now" (paying from own wallet to own shop)
    if (submitMode === 'buy' && viewerIsShopOwner) {
      setFormError(SELF_INVOICE_ERROR_MESSAGE);
      return;
    }

    const isBuyerPayingExisting = Boolean(!isOwnerViewing && existingUnpaidInvoice);

    // Re-enforce authentic DB prices on all added items (anti-tamper guard)
    let lineItems: InvoiceLineItem[] = isBuyerPayingExisting && existingUnpaidInvoice
      ? existingUnpaidInvoice.items
      : addedItems.map((it) => {
          const lockedProd = getRealShopProduct(it.productId);
          const qty = safeQuantity(Number(it.qty), 1);
          const rate =
            lockedProd && Number(lockedProd.finalPrice ?? lockedProd.price) > 0
              ? Number(lockedProd.finalPrice ?? lockedProd.price)
              : Math.max(0, Number(it.rate) || 0);
          const desc = lockedProd
            ? (lockedProd.description && lockedProd.description.trim()) ||
              [lockedProd.size, lockedProd.color].filter(Boolean).join(' ') ||
              it.description ||
              ''
            : it.description || '';
          return {
            ...it,
            qty,
            rate,
            description: desc,
            total: Number((qty * rate).toFixed(2)),
          };
        });

    // If user selected/filled a product in the draft box without tapping + ADD ITEM, include it automatically
    if (!isBuyerPayingExisting && draftName.trim().length > 0 && draftQtyNum > 0) {
      if (!isOwnerViewing && !draftProductId) {
        setFormError('Please select a product from this shop list.');
        return;
      }
      const rawLockedDraft = getRealShopProduct(draftProductId);
      const lockedProd = rawLockedDraft ? mergeProductWithSupplement(rawLockedDraft) : undefined;
      const qty = safeQuantity(draftQtyNum, 1);
      const rate = lockedProd
        ? Math.max(0, Number(lockedProd.finalPrice ?? lockedProd.price) || 0)
        : Math.max(0, draftRateNum);
      if (rate > 0) {
        const desc = lockedProd
          ? (lockedProd.description && lockedProd.description.trim()) ||
            [lockedProd.bagWeight || lockedProd.jerrycanSize || lockedProd.size, lockedProd.color]
              .filter(Boolean)
              .join(' ') ||
            draftDesc.trim()
          : draftDesc.trim();
        const draftItem: InvoiceLineItem = {
          id: `item_${Date.now()}`,
          productId: lockedProd ? lockedProd.id : draftProductId,
          name: lockedProd ? lockedProd.name : draftName.trim(),
          unit: draftUnit.trim() || lockedProd?.productType || 'Pcs',
          productType: lockedProd?.productType || draftProductType || draftUnit.trim() || undefined,
          bagWeight: lockedProd?.bagWeight || draftBagWeight || undefined,
          jerrycanSize: lockedProd?.jerrycanSize || draftJerrycanSize || undefined,
          description: desc,
          image: draftImage,
          qty,
          rate,
          total: Number((qty * rate).toFixed(2)),
          isCustom: !lockedProd && (draftIsCustom || !draftProductId),
        };
        lineItems = [...lineItems, draftItem];
        setAddedItems(lineItems);
        clearAddItemForm();
      }
    }

    if (lineItems.length === 0) {
      setFormError('Add at least 1 product to the invoice.');
      return;
    }

    // PREVENT OVERSELLING (Client-side aggregate check across all line items)
    const reqQtyByProdId = new Map<string, { name: string; totalQty: number; prod: MarketProduct }>();
    for (const it of lineItems) {
      const lockedProd = getRealShopProduct(it.productId);
      if (!lockedProd || lockedProd.unlimitedStock || lockedProd.isService) continue;
      const key = String(lockedProd.id);
      const prev = reqQtyByProdId.get(key);
      if (prev) {
        prev.totalQty += Math.max(0, Number(it.qty) || 0);
      } else {
        reqQtyByProdId.set(key, {
          name: lockedProd.name,
          totalQty: Math.max(0, Number(it.qty) || 0),
          prod: lockedProd,
        });
      }
    }
    for (const entry of reqQtyByProdId.values()) {
      const avail = Math.max(0, Math.round(Number(entry.prod.stock ?? 0)));
      const reserved = Math.max(0, Math.round(Number(entry.prod.reservedStock ?? 0)));
      if (avail <= 0 || entry.totalQty > avail) {
        setFormError(buildOversellErrorMessage(entry.name, avail, reserved, entry.totalQty));
        return;
      }
    }

    const finalDeliveryOption: InvoiceDeliveryOption =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? normalizeDeliveryOption(
            existingUnpaidInvoice.deliveryOption ?? existingUnpaidInvoice.delivery_type,
            existingUnpaidInvoice.delivery_fee
          )
        : deliveryOption === 'naznet_delivery' && !naznetDeliveryAllowed
        ? 'pickup'
        : deliveryOption;

    const finalBreakdownResult = calculateNaznetDeliveryBreakdown(
      lineItems.map((it) => {
        const lp = getRealShopProduct(it.productId);
        const ep = lp ? mergeProductWithSupplement(lp) : undefined;
        const itemCat = ep?.category || resolvedShopCategory;
        const sanitizedType =
          sanitizeProductTypeForCategory(it.productType || ep?.productType || it.unit, itemCat) ||
          it.productType ||
          ep?.productType ||
          undefined;
        return {
          name: it.name,
          qty: Math.max(1, Number(it.qty) || 1),
          productType: sanitizedType,
          bagWeight: it.bagWeight || ep?.bagWeight || ep?.size,
          unit: it.unit,
          category: itemCat,
        };
      }),
      deliveryRates,
      deliveryScope
    );

    const computedSub =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? Number(existingUnpaidInvoice.subtotal || 0)
        : Number(lineItems.reduce((s, it) => s + Number(it.total || 0), 0).toFixed(2));
    const computedDisc =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? Number(existingUnpaidInvoice.discount || 0)
        : Math.min(computedSub, Math.max(0, Number(discountInput) || 0));
    const finalDeliveryFee =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? Number(existingUnpaidInvoice.delivery_fee || 0)
        : finalDeliveryOption === 'naznet_delivery' && naznetDeliveryAllowed
        ? finalBreakdownResult.totalFee
        : 0;
    const finalDeliveryBreakdown =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? existingUnpaidInvoice.delivery_breakdown
        : finalDeliveryOption === 'naznet_delivery'
        ? finalBreakdownResult.lines
        : undefined;
    const existingStoredBuyerFee =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? resolveRecordBuyerFee(existingUnpaidInvoice)
        : 0;
    const finalBuyerFee =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? existingStoredBuyerFee > 0
          ? existingStoredBuyerFee
          : computedSub > 0
          ? Math.max(0, Number(chargeSettings.buyerFee || 0))
          : 0
        : computedSub > 0
        ? Math.max(0, Number(chargeSettings.buyerFee || 0))
        : 0;
    const computedGrand =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? existingStoredBuyerFee > 0
          ? Number(existingUnpaidInvoice.grand_total || 0)
          : Number(Math.max(0, Number(existingUnpaidInvoice.grand_total || 0) + finalBuyerFee).toFixed(2))
        : Number(Math.max(0, computedSub - computedDisc + finalDeliveryFee + finalBuyerFee).toFixed(2));
    const computedBal =
      isBuyerPayingExisting && existingUnpaidInvoice
        ? Number(Math.max(0, computedGrand - Number(existingUnpaidInvoice.amount_paid || 0)).toFixed(2))
        : Number(Math.max(0, computedGrand - amountPaid).toFixed(2));

    setIsSubmitting(true);
    try {
      // Live DB Stock Verification before creating/paying invoice (prevents concurrent overselling)
      const liveStockCheck = await checkLiveProductsStockAvailability(
        lineItems.map((it) => ({
          productId: it.productId,
          name: it.name,
          qty: Number(it.qty) || 0,
        }))
      );
      if (!liveStockCheck.ok) {
        setFormError(liveStockCheck.errorMessage || 'Insufficient stock available.');
        setIsSubmitting(false);
        return;
      }

      // Cross-check buyer phone in public.users to ensure the entered phone does NOT belong to the shop owner
      if (resolvedSellerOwnerId && isValidUuid(resolvedSellerOwnerId)) {
        const cleanDigits = normalizePhoneDigits(buyerPhone.trim());
        if (cleanDigits.length >= 10) {
          try {
            const { data: ownerUserRow } = await supabase
              .from('users')
              .select('id, phone')
              .eq('id', resolvedSellerOwnerId)
              .maybeSingle();
            if (ownerUserRow?.phone && isSamePhone(buyerPhone.trim(), ownerUserRow.phone)) {
              setFormError(SELF_INVOICE_ERROR_MESSAGE);
              return;
            }
          } catch {
            // ignore lookup error
          }
        }
      }

      if (submitMode === 'draft') {
        const res = await createInvoiceInSupabase({
          id: existingUnpaidInvoice?.id,
          invoice_number: invoiceNumber,
          shop_id: shop.shopId || null,
          seller_id: resolvedSellerOwnerId || shop.ownerId || null,
          buyer_id: isOwnerViewing ? null : currentUserId || (user?.id ? String(user.id) : null),
          created_by: currentUserId || (user?.id ? String(user.id) : null),
          shop_name: shop.name,
          shop_phone: shop.phone || liveShopMeta?.phone || '',
          shop_logo_url: shop.logoUrl || liveShopMeta?.logoUrl || null,
          shop_location: shopLocationText,
          buyer_name: buyerName.trim(),
          buyer_phone: buyerPhone.trim(),
          buyer_address: buyerAddress.trim(),
          customer_state: customerState,
          items: lineItems,
          subtotal: computedSub,
          discount: computedDisc,
          deliveryOption: finalDeliveryOption,
          delivery_type: finalDeliveryOption,
          delivery_scope: finalDeliveryOption === 'naznet_delivery' ? deliveryScope : undefined,
          delivery_fee: finalDeliveryFee,
          buyerFee: finalBuyerFee,
          buyer_fee: finalBuyerFee,
          sellerFee: 0,
          seller_fee: 0,
          naznetEarnings: finalBuyerFee,
          naznet_earnings: finalBuyerFee,
          delivery_breakdown: finalDeliveryBreakdown,
          grand_total: computedGrand,
          amount_paid: amountPaid,
          balance_due: computedBal,
          payment_method: paymentMethod,
          note: note.trim(),
          status: 'draft',
        });

        if (!res.success || !res.invoice) {
          setFormError(res.error || 'Could not save draft.');
          return;
        }
        const toastText = `Invoice ${res.invoice.invoice_number} Saved as Draft ✓`;
        onInvoiceCreated?.(res.invoice, toastText);
        setCreatedBannerText('Draft Saved ✓');
        setEscrowPaidSummary(null);
        setPreviewInvoice(res.invoice);
        return;
      }

      // STEP 1: Enforce Escrow Protected Payment Method before deducting Main Wallet
      const payerUserId =
        currentUserId ||
        (user?.id ? String(user.id) : '') ||
        user?.phoneNumber ||
        '';
      if (!payerUserId) {
        setFormError('Please login to your Naznet account to pay via Main Wallet.');
        return;
      }

      const escrowRes = await payInvoiceWithMainWalletEscrow({
        buyerUserId: payerUserId,
        buyerPhone: buyerPhone.trim() || user?.phoneNumber || '',
        buyerName: buyerName.trim(),
        buyerAddress: buyerAddress.trim(),
        customerState,
        existingInvoiceId: existingUnpaidInvoice?.id || null,
        invoiceNumber,
        shop: {
          shopId: shop.shopId || null,
          name: shop.name,
          ownerId: resolvedSellerOwnerId || shop.ownerId || null,
          logoUrl: shop.logoUrl || liveShopMeta?.logoUrl || null,
          phone: shop.phone || liveShopMeta?.phone || '',
          location: shopLocationText,
        },
        items: lineItems,
        subtotal: computedSub,
        discount: computedDisc,
        deliveryOption: finalDeliveryOption,
        deliveryType: finalDeliveryOption,
        deliveryScope: finalDeliveryOption === 'naznet_delivery' ? deliveryScope : undefined,
        deliveryFee: finalDeliveryFee,
        buyerFee: finalBuyerFee,
        deliveryBreakdown: finalDeliveryBreakdown,
        grandTotal: computedGrand,
        paymentMethod,
        note: note.trim(),
      });

      if (escrowRes.insufficientBalance) {
        setInsufficientWalletModal({
          currentBalance: escrowRes.currentBalance ?? 0,
          neededAmount: escrowRes.neededAmount ?? computedGrand,
        });
        return;
      }

      if (!escrowRes.success || !escrowRes.invoice) {
        setFormError(escrowRes.error || 'Could not complete Escrow wallet payment.');
        return;
      }

      // Refresh Buyer's Main Wallet & Transaction History in AppContext
      await fetchSupabaseUserData?.();
      if (user?.id || currentUserId) {
        await fetchUserTransactionsFromSupabase?.(
          String(user?.id || currentUserId),
          user?.phoneNumber || buyerPhone.trim()
        );
      }

      const toastText = `Payment Held in Escrow ✓ — ₦${escrowRes.invoice.grand_total.toLocaleString('en-NG')} deducted from Main Wallet`;
      setEscrowPaidSummary({
        amount: escrowRes.invoice.grand_total,
        escrowCode: escrowRes.escrowCode || escrowRes.invoice.escrow_code || '',
      });
      setCreatedBannerText('Payment Held in Escrow ✓');
      onInvoiceCreated?.(escrowRes.invoice, toastText);
      onEscrowPaymentSuccess?.(escrowRes.invoice);
      setPreviewInvoice(escrowRes.invoice);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyEscrowCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setEscrowCodeCopied(true);
      setTimeout(() => setEscrowCodeCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  if (!isOpen) return null;

  const effectiveViewerId = currentUserId || (user?.id ? String(user.id) : null);

  // ============================================================================
  // INVOICE PREVIEW MODE (Centered Purple Modal + Escrow Code Box for Buyer Only)
  // ============================================================================
  if (previewInvoice) {
    const isCancelled = isCancelledOrderStatus(
      previewInvoice.status,
      previewInvoice.escrow_status
    );
    const isDraft = !isCancelled && previewInvoice.status === 'draft';
    const isCompleted =
      !isCancelled &&
      (previewInvoice.escrow_claimed === true ||
        previewInvoice.escrow_status === 'released' ||
        previewInvoice.status === 'completed' ||
        previewInvoice.status === 'paid');
    const isPendingEscrow =
      !isCancelled &&
      !isCompleted &&
      !isDraft &&
      (previewInvoice.status === 'pending_escrow' ||
        (previewInvoice.escrow_status === 'pending' && Boolean(previewInvoice.escrow_code)));
    const isPaid = isCompleted;

    // PRIVACY LOCK: Never expose unreleased 6-digit Escrow Code to Seller while Pending,
    // NEVER show Escrow Code for cancelled orders,
    // and NEVER expose private Seller Discount / Deposit lines to Buyer!
    const viewerIsBuyer =
      Boolean(escrowPaidSummary) ||
      !isOwnerViewing ||
      (Boolean(effectiveViewerId) && previewInvoice.buyer_id === effectiveViewerId);
    const viewerIsSeller =
      !escrowPaidSummary &&
      Boolean(isOwnerViewing) &&
      !(Boolean(effectiveViewerId) && previewInvoice.buyer_id === effectiveViewerId);
    const canViewEscrowCode =
      !isCancelled &&
      Boolean(previewInvoice.escrow_code) &&
      viewerIsBuyer &&
      (!isOwnerViewing || Boolean(escrowPaidSummary));

    const resolvedReceiptLogoUrl =
      (liveShopMeta?.logoUrl && isValidShopImageUrl(liveShopMeta.logoUrl)
        ? liveShopMeta.logoUrl
        : null) ||
      (previewInvoice.shop_logo_url && isValidShopImageUrl(previewInvoice.shop_logo_url)
        ? previewInvoice.shop_logo_url
        : null) ||
      (shop.logoUrl && isValidShopImageUrl(shop.logoUrl) ? shop.logoUrl : null);

    const resolvedShopName =
      liveShopMeta?.name || previewInvoice.shop_name || shop.name || 'Naznet Market Shop';
    const resolvedShopPhone =
      liveShopMeta?.phone || previewInvoice.shop_phone || shop.phone || '';
    const resolvedShopLocation =
      liveShopMeta?.location || previewInvoice.shop_location || shopLocationText;

    const receiptForActions: ShopInvoice = {
      ...previewInvoice,
      shop_name: resolvedShopName,
      shop_phone: resolvedShopPhone,
      shop_logo_url: resolvedReceiptLogoUrl,
      shop_location: resolvedShopLocation,
    };

    const waUrl = buildInvoiceWhatsAppUrl(
      receiptForActions,
      resolvedShopPhone || undefined,
      false
    );
    const resolvedPreviewDeliveryOption = normalizeDeliveryOption(
      previewInvoice.deliveryOption ?? previewInvoice.delivery_type,
      previewInvoice.delivery_fee
    );
    const resolvedPreviewShopId = String(
      previewInvoice.shop_id || liveShopMeta?.id || shop.shopId || ''
    ).trim();

    const handleOpenShopRidersFromReceipt = () => {
      setActiveShopRidersTarget({
        shopId: resolvedPreviewShopId,
        shopName: resolvedShopName,
        shopPhone: resolvedShopPhone,
        shopLocation: resolvedShopLocation,
        invoiceNumber: previewInvoice.invoice_number,
        escrowCode: canViewEscrowCode ? previewInvoice.escrow_code : null,
        returnScreen: currentScreen || 'single_shop',
      });
      onClose();
      navigateTo('shop_riders');
    };

    const shopInitials = resolvedShopName
      .trim()
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

    const completedOnLabel = previewInvoice.escrow_claimed_at
      ? new Date(previewInvoice.escrow_claimed_at).toLocaleString('en-NG', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      : new Date(previewInvoice.created_at).toLocaleString('en-NG', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });

    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
        <div className="w-[92%] max-w-md max-h-[85vh] bg-white text-slate-900 rounded-[20px] shadow-2xl flex flex-col overflow-hidden">
          {/* Header (Red when Cancelled, Purple Gradient otherwise) */}
          <div
            className={`print:hidden text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0 ${
              isCancelled
                ? 'bg-gradient-to-r from-rose-600 to-red-700'
                : 'bg-gradient-to-r from-[#7C3AED] to-[#9333EA]'
            }`}
          >
            <div>
              <h3 className="text-sm font-black leading-tight">
                {isCancelled
                  ? `Invoice ${previewInvoice.invoice_number} - Cancelled`
                  : createdBannerText || `Invoice ${previewInvoice.invoice_number}`}
              </h3>
              <p className="text-[11px] text-white/90 font-semibold">
                {previewInvoice.invoice_number} •{' '}
                {isCancelled
                  ? 'CANCELLED - REFUNDED'
                  : isCompleted
                  ? 'Completed ✓'
                  : new Date(previewInvoice.created_at).toLocaleDateString('en-NG')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              aria-label="Close invoice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Invoice Document Body */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
            {/* BIG RED CANCELLED - REFUNDED Banner + Invalidated Escrow Code Notice */}
            {isCancelled ? (
              <div className="rounded-2xl bg-rose-50 border-2 border-rose-500 p-3.5 text-center space-y-2 shadow-xs">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-rose-600 text-white text-xs font-black uppercase tracking-wider shadow-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>CANCELLED - REFUNDED</span>
                </span>
                <p className="text-xs font-bold text-rose-800 leading-snug">
                  This escrow code is no longer valid - Order was cancelled.
                </p>
              </div>
            ) : escrowPaidSummary ? (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-black block">Payment Held in Escrow ✓</span>
                  <span className="text-[11px] text-emerald-800">
                    ₦{escrowPaidSummary.amount.toLocaleString('en-NG')} deducted from your Main Wallet
                  </span>
                </div>
              </div>
            ) : createdBannerText ? (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-black flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  {createdBannerText} — Total ₦
                  {previewInvoice.grand_total.toLocaleString('en-NG')}
                </span>
              </div>
            ) : null}

            {/* Big Yellow Centered Box: YOUR ESCROW CODE (Buyer ONLY while Pending Escrow — NEVER when Cancelled) */}
            {!isCancelled && canViewEscrowCode && isPendingEscrow && previewInvoice.escrow_code && (
              <div className="print:hidden bg-amber-50 border-2 border-amber-400 rounded-2xl p-3.5 text-center space-y-2 shadow-xs">
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-800 block">
                  YOUR ESCROW CODE
                </span>
                <div className="py-1.5 px-3 bg-white rounded-xl border border-amber-300 inline-block">
                  <span className="font-mono text-2xl font-black tracking-[0.22em] text-amber-950">
                    {String(previewInvoice.escrow_code).split('').join(' ')}
                  </span>
                </div>
                <p className="text-[10.5px] font-bold text-amber-900 leading-snug">
                  Show this code to Seller ONLY after you receive your goods
                </p>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleCopyEscrowCode(String(previewInvoice.escrow_code))}
                    className="py-2 px-2 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                  >
                    {escrowCodeCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied ✓</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                  <a
                    href={buildEscrowCodeWhatsAppUrl(
                      previewInvoice,
                      String(previewInvoice.escrow_code),
                      shop.phone || previewInvoice.shop_phone || undefined
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[10.5px] flex items-center justify-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Share Code WA</span>
                  </a>
                </div>
              </div>
            )}

            {/* Option 2 Receipt Notice: Pickup Yourself */}
            {!isCancelled && resolvedPreviewDeliveryOption === 'pickup' && (
              <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-3 space-y-1">
                <p className="text-[11px] font-black text-emerald-900 leading-snug">
                  {PICKUP_RECEIPT_NOTICE}
                </p>
                <p className="text-[10px] font-semibold text-emerald-700 leading-snug">
                  You can share your Escrow Code with anyone collecting on your behalf. The shop will verify the Escrow Code before releasing your goods.
                </p>
              </div>
            )}

            {/* Option 3 Receipt CTA: Contact Shop's Riders */}
            {!isCancelled && resolvedPreviewDeliveryOption === 'shop_rider' && (
              <div className="print:hidden bg-purple-50 border-2 border-purple-300 rounded-2xl p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <Truck className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
                  <div className="text-[11px] text-purple-950">
                    <span className="font-black block">
                      Contact Shop&apos;s Riders — Tuntuɓi Rider na Shagon
                    </span>
                    <span className="text-[10px] text-purple-700 font-semibold">
                      Delivery Fee is ₦0 on Naznet. Contact one of {resolvedShopName}&apos;s registered riders to arrange &amp; pay delivery directly.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleOpenShopRidersFromReceipt}
                  className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Truck className="w-4 h-4 shrink-0" />
                  <span>Contact Shop&apos;s Riders</span>
                </button>
              </div>
            )}

            {/* Shop Logo Circular (Gold Border) + Shop Details */}
            <div className="flex items-center gap-3 pb-3 border-b border-slate-200">
              {resolvedReceiptLogoUrl && !logoImgError ? (
                <img
                  src={getThumbnailUrl(resolvedReceiptLogoUrl)}
                  alt={resolvedShopName}
                  loading="lazy"
                  decoding="async"
                  onError={() => setLogoImgError(true)}
                  className="w-14 h-14 rounded-full object-cover border-[3px] border-[#FFD700] bg-white shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-[#7C3AED] text-white border-[3px] border-[#FFD700] flex items-center justify-center font-black text-base shrink-0">
                  {shopInitials}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <h4 className="text-sm font-black text-slate-900 uppercase truncate">
                  {resolvedShopName}
                </h4>
                <p className="text-[10.5px] text-slate-500 truncate">
                  {resolvedShopLocation}
                </p>
                {resolvedShopPhone && (
                  <p className="text-[10.5px] font-mono text-slate-600">
                    {resolvedShopPhone}
                  </p>
                )}
                {(liveShopMeta?.ownerName ||
                  liveShopMeta?.ownerPhotoUrl ||
                  liveShopMeta?.cacVerified ||
                  liveShopMeta?.cacCertificateUrl) && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-1">
                    {(liveShopMeta?.ownerPhotoUrl || liveShopMeta?.ownerName) && (
                      <span className="inline-flex items-center gap-1 bg-orange-50 border border-orange-200 text-orange-800 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold">
                        {liveShopMeta.ownerPhotoUrl &&
                          isValidShopImageUrl(liveShopMeta.ownerPhotoUrl) && (
                            <img
                              src={getThumbnailUrl(liveShopMeta.ownerPhotoUrl)}
                              alt="Owner"
                              loading="lazy"
                              decoding="async"
                              className="w-3.5 h-3.5 rounded-full object-cover border border-orange-400"
                            />
                          )}
                        <span className="truncate max-w-[110px]">
                          {liveShopMeta.ownerName || 'Shop Owner'}
                        </span>
                      </span>
                    )}
                    {(liveShopMeta?.cacVerified || liveShopMeta?.cacCertificateUrl) && (
                      <span className="inline-flex items-center gap-1 bg-emerald-50 border border-emerald-200 text-emerald-700 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold">
                        {liveShopMeta.cacCertificateUrl &&
                          isValidShopImageUrl(liveShopMeta.cacCertificateUrl) && (
                            <img
                              src={getThumbnailUrl(liveShopMeta.cacCertificateUrl)}
                              alt="CAC"
                              loading="lazy"
                              decoding="async"
                              className="w-3.5 h-3.5 rounded-xs object-cover border border-emerald-400"
                            />
                          )}
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        <span>CAC Verified</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="text-right shrink-0">
                <span className="text-[11px] font-mono font-black text-[#7C3AED] block">
                  {previewInvoice.invoice_number}
                </span>
                <span
                  className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase ${
                    isCancelled
                      ? 'bg-rose-600 text-white border border-rose-700'
                      : isDraft
                      ? 'bg-slate-200 text-slate-700'
                      : isCompleted
                      ? 'bg-[#E8F5E9] text-[#2E7D32] border border-[#A5D6A7]'
                      : isPendingEscrow
                      ? 'bg-[#FFF3E0] text-[#E65100] border border-[#FFCC80]'
                      : 'bg-purple-100 text-[#7C3AED]'
                  }`}
                >
                  {isCancelled
                    ? 'CANCELLED - REFUNDED'
                    : isDraft
                    ? 'DRAFT'
                    : isCompleted
                    ? 'COMPLETED ✓'
                    : isPendingEscrow
                    ? 'PENDING ESCROW'
                    : 'UNPAID'}
                </span>
              </div>
            </div>

            {/* Billed To */}
            <div className="bg-[#F9F5FF] rounded-xl p-2.5 border border-purple-200 text-xs space-y-0.5">
              <span className="text-[10px] font-black uppercase tracking-wide text-[#7C3AED] block">
                Billed To
              </span>
              <p className="font-bold text-slate-900">
                {previewInvoice.buyer_name} ({previewInvoice.buyer_phone})
              </p>
              {previewInvoice.buyer_address && (
                <p className="text-[11px] text-slate-600">{previewInvoice.buyer_address}</p>
              )}
              <p className="text-[10.5px] text-slate-500">
                Delivery Option:{' '}
                <strong className="text-slate-800">
                  {resolvedPreviewDeliveryOption === 'pickup'
                    ? 'Pickup Yourself (FREE)'
                    : resolvedPreviewDeliveryOption === 'shop_rider'
                    ? "Contact Shop's Riders (Pay Rider Directly)"
                    : `Naznet Delivery (₦${previewInvoice.delivery_fee.toLocaleString('en-NG')})`}
                </strong>
              </p>
              {previewInvoice.customer_state && (
                <p className="text-[10px] text-slate-500">
                  Customer State: <strong className="text-slate-700">{previewInvoice.customer_state}</strong>
                </p>
              )}
            </div>

            {/* Items Table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-[11px]">
                <thead className="bg-[#F9F5FF] text-[#7C3AED] uppercase text-[9.5px] font-black">
                  <tr>
                    <th className="text-left py-2 px-2.5">Name</th>
                    <th className="text-center py-2 px-1.5">Qty</th>
                    <th className="text-right py-2 px-2">Rate</th>
                    <th className="text-right py-2 px-2.5">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewInvoice.items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 px-2.5">
                        <span className="font-semibold text-slate-900 block">
                          {it.name}
                          {it.description ? ` (${it.description})` : ''}
                        </span>
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono">
                        {it.qty}
                        {it.unit && it.unit !== 'Pcs' ? ` ${it.unit}` : ''}
                      </td>
                      <td className="py-2 px-2 text-right font-mono">
                        ₦{it.rate.toLocaleString('en-NG')}
                      </td>
                      <td className="py-2 px-2.5 text-right font-black text-slate-900">
                        ₦{it.total.toLocaleString('en-NG')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals Summary (with clear Shop vs Naznet Delivery split) */}
            <div className="bg-[#F9F5FF] border border-purple-200 rounded-xl p-3 space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal (Items):</span>
                <span className="font-bold text-slate-900">
                  ₦{previewInvoice.subtotal.toLocaleString('en-NG')}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  {resolvedPreviewDeliveryOption === 'naznet_delivery' && previewInvoice.delivery_fee > 0
                    ? `Delivery (${formatDeliveryScopeLabel(
                        previewInvoice.delivery_scope ??
                          previewInvoice.delivery_breakdown?.[0]?.scope ??
                          resolveDeliveryScope(
                            resolvedShopPhysicalState || shop.state,
                            previewInvoice.customer_state
                          )
                      )}):`
                    : `Delivery (${DELIVERY_OPTION_SHORT_LABELS[resolvedPreviewDeliveryOption]}):`}
                </span>
                <span className="font-bold text-emerald-700">
                  {resolvedPreviewDeliveryOption === 'naznet_delivery' && previewInvoice.delivery_fee > 0
                    ? `₦${previewInvoice.delivery_fee.toLocaleString('en-NG')}`
                    : resolvedPreviewDeliveryOption === 'shop_rider'
                    ? '₦0 (Shop Rider)'
                    : 'FREE'}
                </span>
              </div>
              {resolvedPreviewDeliveryOption === 'naznet_delivery' &&
                Array.isArray(previewInvoice.delivery_breakdown) &&
                previewInvoice.delivery_breakdown.length > 0 && (
                  <div className="pl-2 pt-0.5 pb-1 space-y-0.5 border-l-2 border-purple-200">
                    {previewInvoice.delivery_breakdown.map((b, bIdx) => (
                      <div
                        key={`${b.name}_${bIdx}`}
                        className="flex justify-between text-[10px] text-slate-500"
                      >
                        <span className="truncate pr-2">
                          {b.qty} × {b.name} ({b.rateLabel} @ ₦{b.unitRate.toLocaleString('en-NG')})
                        </span>
                        <span className="font-bold text-slate-700 shrink-0">
                          ₦{b.lineFee.toLocaleString('en-NG')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              {viewerIsSeller && (
                <div className="print:hidden flex justify-between text-slate-600">
                  <span className="flex items-center gap-1">
                    <span>Discount:</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-100 text-[#7C3AED]">
                      Seller Only
                    </span>
                  </span>
                  <span className="font-bold text-rose-600">
                    -₦{previewInvoice.discount.toLocaleString('en-NG')}
                  </span>
                </div>
              )}
              {resolveRecordBuyerFee(previewInvoice) > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span>Buyer Fee:</span>
                  <span className="font-bold text-[#7C3AED]">
                    ₦{resolveRecordBuyerFee(previewInvoice).toLocaleString('en-NG')}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-purple-200 text-sm font-black text-slate-900">
                <span>{isPaid || isPendingEscrow ? 'Total Paid:' : 'GRAND TOTAL:'}</span>
                <span className="text-[#7C3AED]">
                  ₦{previewInvoice.grand_total.toLocaleString('en-NG')}
                </span>
              </div>
              {((resolvedPreviewDeliveryOption === 'naznet_delivery' && previewInvoice.delivery_fee > 0) ||
                resolveRecordBuyerFee(previewInvoice) > 0) && (
                <div className="mt-1.5 p-2 rounded-lg bg-white border border-purple-200/80 space-y-0.5 text-[11px]">
                  <div className="flex justify-between font-bold text-emerald-700">
                    <span>Shop Earnings (Items):</span>
                    <span>
                      ₦
                      {Math.max(
                        0,
                        Number(previewInvoice.grand_total || 0) -
                          (resolvedPreviewDeliveryOption === 'naznet_delivery'
                            ? Number(previewInvoice.delivery_fee || 0)
                            : 0) -
                          resolveRecordBuyerFee(previewInvoice)
                      ).toLocaleString('en-NG')}
                    </span>
                  </div>
                  {resolvedPreviewDeliveryOption === 'naznet_delivery' &&
                    previewInvoice.delivery_fee > 0 && (
                      <div className="flex justify-between font-bold text-[#7C3AED]">
                        <span>Naznet Delivery Earnings:</span>
                        <span>₦{Number(previewInvoice.delivery_fee || 0).toLocaleString('en-NG')}</span>
                      </div>
                    )}
                  {resolveRecordBuyerFee(previewInvoice) > 0 && (
                    <div className="flex justify-between font-bold text-[#7C3AED]">
                      <span>Buyer Fee (to Naznet):</span>
                      <span>₦{resolveRecordBuyerFee(previewInvoice).toLocaleString('en-NG')}</span>
                    </div>
                  )}
                </div>
              )}
              {viewerIsSeller && (
                <div className="print:hidden flex justify-between text-[11px] text-slate-600 items-center gap-1">
                  <span className="flex items-center gap-1">
                    <span>Amount Paid / Deposit:</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-purple-100 text-[#7C3AED]">
                      Seller Only
                    </span>
                  </span>
                  <span className="font-bold text-slate-900 text-right">
                    ₦{previewInvoice.amount_paid.toLocaleString('en-NG')}
                    {isCompleted && (
                      <span className="ml-1 text-[10px] font-bold text-[#2E7D32]">
                        (Released to Seller ✓)
                      </span>
                    )}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-xs font-black">
                <span>BALANCE DUE:</span>
                <span
                  className={
                    isCancelled
                      ? 'text-rose-600'
                      : isCompleted
                      ? 'text-[#2E7D32]'
                      : isPendingEscrow
                      ? 'text-[#E65100]'
                      : 'text-rose-600'
                  }
                >
                  {isCancelled
                    ? '₦0 - REFUNDED TO BUYER'
                    : isCompleted
                    ? '₦0 (RELEASED ✓)'
                    : isPendingEscrow
                    ? '₦0 (HELD IN ESCROW 🛡️)'
                    : `₦${previewInvoice.balance_due.toLocaleString('en-NG')}`}
                </span>
              </div>
              {isCancelled && (
                <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 flex justify-between items-center gap-2 text-[11.5px] font-black text-emerald-700">
                  <span>Amount Refunded:</span>
                  <span>
                    ₦{previewInvoice.grand_total.toLocaleString('en-NG')} to Buyer Wallet
                  </span>
                </div>
              )}
              {isCompleted && (
                <div className="pt-1.5 mt-1 border-t border-purple-200/70 space-y-1 text-[11px]">
                  <div className="flex justify-between items-center gap-2">
                    <span className="font-bold text-slate-500">Completed On:</span>
                    <span className="font-bold text-slate-700">{completedOnLabel}</span>
                  </div>
                  {previewInvoice.escrow_code && (
                    <div className="flex justify-between items-center gap-2">
                      <span className="font-bold text-slate-500">Escrow Code:</span>
                      <span className="font-mono font-black text-[#2E7D32]">
                        {previewInvoice.escrow_code} ✓ Verified
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {previewInvoice.note && (
              <p className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-2 border border-slate-200">
                <strong className="text-slate-800">Note:</strong> {previewInvoice.note}
              </p>
            )}

            <div
              className={`flex items-center justify-center gap-1.5 text-[11px] font-bold pt-1 text-center ${
                isCancelled
                  ? 'text-rose-600'
                  : isCompleted
                  ? 'text-[#2E7D32]'
                  : 'text-emerald-700'
              }`}
            >
              {isCancelled ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isCancelled
                  ? 'Cancelled - Money Returned to Buyer'
                  : isCompleted
                  ? 'Completed ✓ - Goods Delivered + Payment Released - Protected by Naznet Escrow'
                  : 'Protected by Naznet Escrow'}
              </span>
            </div>
          </div>

          {/* Fixed Bottom Actions inside Preview */}
          <div className="print:hidden p-3 bg-white border-t border-purple-100 space-y-2 shrink-0">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-[46px] rounded-[12px] bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:brightness-110 text-white font-black text-xs flex items-center justify-center gap-2 shadow-md"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Share Receipt</span>
            </a>

            <div className={`grid ${isCancelled || !isOwnerViewing ? 'grid-cols-2' : 'grid-cols-3'} gap-2`}>
              <button
                type="button"
                disabled={isDownloadingReceipt}
                onClick={async () => {
                  setIsDownloadingReceipt(true);
                  try {
                    await downloadInvoiceReceiptImage(receiptForActions);
                  } finally {
                    setIsDownloadingReceipt(false);
                  }
                }}
                className="py-2 px-2 rounded-xl border border-purple-300 text-[#7C3AED] font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer hover:bg-purple-50 disabled:opacity-60"
              >
                {isDownloadingReceipt ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{isDownloadingReceipt ? 'Saving...' : 'Download Receipt'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (typeof window !== 'undefined' && typeof window.print === 'function') {
                    window.print();
                  }
                }}
                className="py-2 px-2 rounded-xl border border-purple-300 text-[#7C3AED] font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer hover:bg-purple-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>

              {!isCancelled && isOwnerViewing && (
                <button
                  type="button"
                  onClick={() => {
                    setPreviewInvoice(null);
                    setCreatedBannerText(null);
                    setEscrowPaidSummary(null);
                  }}
                  className="py-2 px-2 rounded-xl bg-purple-100 hover:bg-purple-200 text-[#7C3AED] font-bold text-[11px] cursor-pointer"
                >
                  New Invoice
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 100% READ-ONLY BUYER REVIEW & PAY MODE (Existing Unpaid Invoice — NO INPUTS!)
  // ============================================================================
  if (!isOwnerViewing && existingUnpaidInvoice) {
    const lockedItems = Array.isArray(existingUnpaidInvoice.items)
      ? existingUnpaidInvoice.items
      : [];
    const lockedSub = Number(existingUnpaidInvoice.subtotal || 0);
    const lockedDelivery = Number(existingUnpaidInvoice.delivery_fee || 0);
    const storedLockedBuyerFee = resolveRecordBuyerFee(existingUnpaidInvoice);
    const lockedBuyerFee =
      storedLockedBuyerFee > 0
        ? storedLockedBuyerFee
        : lockedSub > 0
        ? Math.max(0, Number(chargeSettings.buyerFee || 0))
        : 0;
    const lockedGrand =
      storedLockedBuyerFee > 0
        ? Number(existingUnpaidInvoice.grand_total || 0)
        : Number(existingUnpaidInvoice.grand_total || 0) + lockedBuyerFee;
    const lockedBal = Number(
      Math.max(0, lockedGrand - Number(existingUnpaidInvoice.amount_paid || 0)).toFixed(2)
    );

    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
        <div className="w-[92%] max-w-md max-h-[85vh] bg-white text-slate-900 rounded-[20px] shadow-2xl flex flex-col overflow-hidden">
          <div className="bg-gradient-to-r from-[#7C3AED] to-[#9333EA] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h3 className="text-sm font-black leading-tight truncate">
                🧾 Review &amp; Pay Invoice - {shop.name}
              </h3>
              <p className="text-[10.5px] text-purple-100 font-semibold mt-0.5 truncate">
                {existingUnpaidInvoice.invoice_number} • Read-Only Buyer View
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white shrink-0 cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
            <div className="bg-[#F9F5FF] border border-purple-200 rounded-xl p-3 text-xs space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-[#7C3AED] block">
                Billed To
              </span>
              <p className="font-bold text-slate-900">
                {existingUnpaidInvoice.buyer_name} ({existingUnpaidInvoice.buyer_phone})
              </p>
              {existingUnpaidInvoice.buyer_address && (
                <p className="text-[11px] text-slate-600">{existingUnpaidInvoice.buyer_address}</p>
              )}
              <p className="text-[11px] text-slate-600">
                Delivery Option:{' '}
                <strong className="text-slate-900">
                  {(() => {
                    const opt = normalizeDeliveryOption(
                      existingUnpaidInvoice.deliveryOption ?? existingUnpaidInvoice.delivery_type,
                      lockedDelivery
                    );
                    if (opt === 'pickup') return 'Pickup Yourself (FREE)';
                    if (opt === 'shop_rider') return "Contact Shop's Riders (Pay Rider Directly)";
                    return `Naznet Delivery (₦${lockedDelivery.toLocaleString('en-NG')})`;
                  })()}
                </strong>
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-[11px]">
                <thead className="bg-[#F9F5FF] text-[#7C3AED] uppercase text-[9.5px] font-black">
                  <tr>
                    <th className="text-left py-2 px-2.5">Item</th>
                    <th className="text-center py-2 px-1.5">Qty</th>
                    <th className="text-right py-2 px-2">Rate</th>
                    <th className="text-right py-2 px-2.5">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lockedItems.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 px-2.5">
                        <span className="font-bold text-slate-900 block">{it.name}</span>
                        {it.description && (
                          <span className="text-[10px] text-slate-500 block">{it.description}</span>
                        )}
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono font-bold">
                        {Number(it.qty)}
                        {it.unit && it.unit !== 'Pcs' ? ` ${it.unit}` : ''}
                      </td>
                      <td className="py-2 px-2 text-right font-mono text-slate-700">
                        ₦{Number(it.rate || 0).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2 px-2.5 text-right font-black text-slate-900">
                        ₦{Number(it.total || Number(it.qty) * Number(it.rate) || 0).toLocaleString('en-NG')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Buyer Summary: Subtotal (Items), Delivery, Naznet Service Fee (Buyer), Total to Pay */}
            <div className="bg-[#F9F5FF] border border-purple-200 rounded-xl p-3 space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal (Items):</span>
                <span className="font-bold text-slate-900">
                  ₦{lockedSub.toLocaleString('en-NG')}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{lockedDelivery > 0 ? 'Delivery (to Naznet):' : 'Delivery:'}</span>
                <span className="font-bold text-emerald-700">
                  {lockedDelivery > 0
                    ? `₦${lockedDelivery.toLocaleString('en-NG')}`
                    : normalizeDeliveryOption(
                        existingUnpaidInvoice.deliveryOption ?? existingUnpaidInvoice.delivery_type,
                        lockedDelivery
                      ) === 'shop_rider'
                    ? '₦0 (Shop Rider)'
                    : 'FREE'}
                </span>
              </div>
              {lockedBuyerFee > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span>Naznet Service Fee (Buyer):</span>
                  <span className="font-bold text-[#7C3AED]">
                    ₦{lockedBuyerFee.toLocaleString('en-NG')}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center pt-1.5 border-t border-purple-200 text-sm font-black text-slate-900">
                <span>Total to Pay:</span>
                <span className="text-[#7C3AED] text-base">
                  ₦{lockedGrand.toLocaleString('en-NG')}
                </span>
              </div>
              {(lockedDelivery > 0 || lockedBuyerFee > 0) && (
                <div className="mt-1 p-2 rounded-lg bg-white border border-purple-200/80 space-y-0.5 text-[11px]">
                  <div className="flex justify-between font-bold text-emerald-700">
                    <span>Shop Earnings (Items):</span>
                    <span>
                      ₦{Math.max(0, lockedGrand - lockedDelivery - lockedBuyerFee).toLocaleString('en-NG')}
                    </span>
                  </div>
                  {lockedDelivery > 0 && (
                    <div className="flex justify-between font-bold text-[#7C3AED]">
                      <span>Naznet Delivery Earnings:</span>
                      <span>₦{lockedDelivery.toLocaleString('en-NG')}</span>
                    </div>
                  )}
                  {lockedBuyerFee > 0 && (
                    <div className="flex justify-between font-bold text-[#7C3AED]">
                      <span>Naznet Service Fee (Buyer):</span>
                      <span>₦{lockedBuyerFee.toLocaleString('en-NG')}</span>
                    </div>
                  )}
                </div>
              )}
              <div className="flex justify-between text-xs font-black">
                <span>BALANCE DUE:</span>
                <span className="text-rose-600">₦{lockedBal.toLocaleString('en-NG')}</span>
              </div>
            </div>

            {existingUnpaidInvoice.note && (
              <p className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-2 border border-slate-200">
                <strong className="text-slate-800">Seller Note:</strong> {existingUnpaidInvoice.note}
              </p>
            )}

            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-[10.5px] font-bold text-emerald-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>100% Escrow Protected - Your money is safe until you confirm delivery</span>
            </div>
          </div>

          <div className="shrink-0 bg-white border-t border-purple-200 p-3 space-y-2">
            {formError && (
              <div className="px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={isSubmitting || isRejectingInvoice}
              onClick={() => handleSubmit('buy')}
              className="w-full h-[48px] rounded-[12px] bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:brightness-110 text-white font-black text-xs shadow-lg shadow-purple-700/30 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-300" />
                  <span>Accept &amp; Pay ₦{lockedGrand.toLocaleString('en-NG')} (Escrow)</span>
                </>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSubmitting || isRejectingInvoice}
                onClick={handleRejectExistingInvoice}
                className="py-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60"
              >
                {isRejectingInvoice ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>Reject Invoice</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting || isRejectingInvoice}
                onClick={onClose}
                className="py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>

        {/* Red Insufficient Main Wallet Balance Modal */}
        {insufficientWalletModal && (
          <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-[88%] max-w-sm bg-white rounded-2xl border-2 border-rose-500 shadow-2xl overflow-hidden">
              <div className="bg-rose-600 text-white px-4 py-3 flex items-center gap-2">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <h4 className="text-sm font-black">Insufficient Balance</h4>
              </div>
              <div className="p-4 space-y-3 text-xs text-slate-800">
                <p className="font-bold text-rose-700 leading-relaxed">
                  Your Main Wallet: ₦
                  {insufficientWalletModal.currentBalance.toLocaleString('en-NG')}, Needed: ₦
                  {insufficientWalletModal.neededAmount.toLocaleString('en-NG')}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setInsufficientWalletModal(null);
                      onClose();
                      if (onNavigateFundWallet) {
                        onNavigateFundWallet();
                      } else {
                        navigateTo('fund_wallet');
                      }
                    }}
                    className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Fund Wallet</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInsufficientWalletModal(null)}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // CREATE INVOICE FORM MODAL (Centered Purple Modal + Fixed Submit Button)
  // ============================================================================
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="w-[92%] max-w-md max-h-[85vh] bg-white text-slate-900 rounded-[20px] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Purple Header (#7C3AED -> #9333EA) */}
        <div className="bg-gradient-to-r from-[#7C3AED] to-[#9333EA] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-black leading-tight truncate">
              🧾 Create Invoice - {shop.name}
            </h3>
            <p className="text-[10.5px] text-purple-100 font-semibold mt-0.5 truncate">
              Invoice No: {invoiceNumber} (auto)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white shrink-0 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable White Body */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4 bg-white">
          {/* SECTION 1: BUYER INFORMATION */}
          <div className="space-y-2">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-[#7C3AED]">
              1. BUYER INFORMATION
            </h4>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                  Buyer Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Full Name"
                  value={buyerName}
                  onChange={(e) => {
                    setBuyerName(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                  Buyer Phone <span className="text-rose-600">*</span>
                </label>
                <input
                  type="tel"
                  placeholder="080XXXXXXXX"
                  value={buyerPhone}
                  onChange={(e) => {
                    setBuyerPhone(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                  Customer State <span className="text-rose-600">*</span>
                </label>
                <select
                  value={customerState}
                  onChange={(e) => setCustomerState(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#7C3AED]"
                >
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                  Buyer Address (optional)
                </label>
                <input
                  type="text"
                  placeholder="House no, Street, City"
                  value={buyerAddress}
                  onChange={(e) => setBuyerAddress(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: INVOICE ITEMS (X/20) - Compact Added List + Inline Add Form */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-[#7C3AED]">
                2. INVOICE ITEMS ({addedItems.length}/20)
              </h4>
              {itemAddedToast && (
                <span className="text-[10.5px] font-black text-emerald-600">
                  Item Added ✓
                </span>
              )}
            </div>

            {/* A) ADDED ITEMS LIST (On Top - Compact Rows with Inline Qty + Locked Rate + Subtotal) */}
            {addedItems.length > 0 && (
              <div className="border border-purple-200 rounded-xl bg-white divide-y divide-purple-100">
                {addedItems.map((it) => {
                  const lockedProd = getRealShopProduct(it.productId);
                  const displayRate =
                    lockedProd && Number(lockedProd.finalPrice ?? lockedProd.price) > 0
                      ? Number(lockedProd.finalPrice ?? lockedProd.price)
                      : Number(it.rate) || 0;
                  const displayItemSub = Number((Number(it.qty || 1) * displayRate).toFixed(2));
                  return (
                    <div key={it.id} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 truncate">
                          {it.name}
                          {it.description ? (
                            <span className="font-normal text-slate-500 ml-1">
                              ({it.description})
                            </span>
                          ) : null}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-black text-[#7C3AED] tabular-nums">
                            {formatNaira(displayItemSub)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveAddedItem(it.id)}
                            className="w-5 h-5 rounded-full bg-slate-200 hover:bg-rose-100 text-slate-700 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                            aria-label="Remove item"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <div className="inline-flex items-center gap-1 bg-purple-50 border border-purple-200 rounded-lg px-1 py-0.5">
                            <button
                              type="button"
                              onClick={() => handleAdjustAddedItemQty(it.id, Number(it.qty) - 1)}
                              disabled={Number(it.qty) <= 1}
                              className="w-4 h-4 rounded bg-white text-slate-700 hover:text-[#7C3AED] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-2.5 h-2.5" />
                            </button>
                            <span className="font-mono font-black text-[10.5px] text-slate-900 px-1">
                              {Number(it.qty)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAdjustAddedItemQty(it.id, Number(it.qty) + 1)}
                              className="w-4 h-4 rounded bg-white text-slate-700 hover:text-[#7C3AED] flex items-center justify-center cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-2.5 h-2.5" />
                            </button>
                          </div>
                          <span>x</span>
                          <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-slate-700">
                            <Lock className="w-2.5 h-2.5 text-slate-400" />
                            <span>{formatNaira(displayRate)}</span>
                          </span>
                        </div>
                        <span className="text-[10px] font-bold text-slate-500">
                          Subtotal: ₦{displayItemSub.toLocaleString('en-NG')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* B) ADD NEW ITEM FORM (Below list, inside Section 2, PURPLE styled) */}
            <div className="bg-[#F9F5FF] border border-purple-200 rounded-xl p-2.5 space-y-2">
              {/* Row: Label Product/Services + Search Input + X Clear + PURPLE [+ ADD ITEM] */}
              <div className="relative">
                <label className="block text-[10.5px] font-bold text-[#7C3AED] mb-1">
                  Product/Services
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder={
                        isOwnerViewing
                          ? 'Search shop product or type service...'
                          : 'Select product from this shop...'
                      }
                      value={draftName}
                      onFocus={() => setProductDropdownOpen(true)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftName(val);
                        setDraftProductId(null);
                        setDraftStock(null);
                        setDraftUnlimited(true);
                        if (isOwnerViewing) {
                          setDraftIsCustom(true);
                        } else {
                          // Buyers cannot type custom prices; reset locked fields until a real Shop product is picked
                          setDraftIsCustom(false);
                          setDraftRate('');
                          setDraftDesc('');
                        }
                        setProductDropdownOpen(true);
                      }}
                      className="w-full pl-2.5 pr-7 py-2 bg-white border border-purple-200 rounded-xl text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#7C3AED]"
                    />
                    {draftName && (
                      <button
                        type="button"
                        onClick={clearAddItemForm}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label="Clear product"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="px-3 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-black text-[11px] whitespace-nowrap shadow-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>ADD ITEM</span>
                  </button>
                </div>

                {/* Dropdown List Below Input (White Card with Shadow) */}
                {productDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-purple-200 rounded-xl shadow-xl z-40 max-h-48 overflow-y-auto divide-y divide-purple-100">
                    <div className="px-2.5 py-1.5 bg-[#F9F5FF] flex items-center justify-between text-[10px] font-bold text-[#7C3AED]">
                      <span>
                        {shop.name} Products ({matchingShopProducts.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setProductDropdownOpen(false)}
                        className="cursor-pointer hover:underline"
                      >
                        Close
                      </button>
                    </div>

                    {matchingShopProducts.map((p) => {
                      const priceVal = Number(p.finalPrice ?? p.price) || 0;
                      const isUnlim = Boolean(p.unlimitedStock || p.isService);
                      const stockVal = Math.max(0, Math.round(Number(p.stock ?? 0)));
                      const isProdOut = !isUnlim && stockVal <= 0;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={isProdOut}
                          onClick={() => handleSelectShopProduct(p)}
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left transition ${
                            isProdOut
                              ? 'bg-rose-50/60 opacity-65 cursor-not-allowed'
                              : 'hover:bg-purple-50 cursor-pointer'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {p.name}
                              </span>
                              {isProdOut && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[8.5px] font-black uppercase shrink-0">
                                  OUT OF STOCK
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-[10px] ${
                                isProdOut
                                  ? 'text-rose-600 font-bold'
                                  : !isUnlim && stockVal <= 10
                                  ? 'text-amber-600 font-bold'
                                  : 'text-slate-500'
                              }`}
                            >
                              {isUnlim
                                ? 'In Stock'
                                : isProdOut
                                ? 'Stock: 0 (Cannot sell)'
                                : `Stock: ${stockVal}`}
                              {p.size ? ` • ${p.size}` : ''}
                            </span>
                          </div>
                          <span className="text-xs font-black text-[#7C3AED] tabular-nums shrink-0">
                            ₦{priceVal.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </button>
                      );
                    })}

                    {isOwnerViewing && draftName.trim() && (
                      <button
                        type="button"
                        onClick={handleSelectCustomProduct}
                        className="w-full px-3 py-2 bg-purple-50 hover:bg-purple-100 text-left text-[11px] font-bold text-[#7C3AED] flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Custom Service: {draftName.trim()}</span>
                      </button>
                    )}

                    {matchingShopProducts.length === 0 && (
                      <div className="px-3 py-2.5 text-[11px] text-slate-500 text-center">
                        {isOwnerViewing
                          ? 'No matching shop product. Tap Add Custom Service above.'
                          : 'No matching product found in this shop.'}
                      </div>
                    )}
                  </div>
                )}

                {/* Balance Stock after Invoice / Low Stock Red Warning */}
                {balanceStockAfter !== null && (
                  <p
                    className={`text-[10.5px] mt-1 font-semibold ${
                      isOverStock ? 'text-rose-600' : 'text-slate-500'
                    }`}
                  >
                    {isOverStock
                      ? `Only ${draftStock} left in stock. You cannot buy ${draftQtyNum}.`
                      : `Balance Stock after Invoice: ${balanceStockAfter.toLocaleString('en-NG')}`}
                  </p>
                )}
              </div>

              {/* Row: Qty | Rate (₦) [LOCKED] side by side with divider */}
              <div className="grid grid-cols-2 bg-white border border-purple-200 rounded-xl overflow-hidden">
                <div className="px-2.5 py-1.5 border-r border-purple-100">
                  <label className="block text-[9.5px] font-bold text-slate-600">
                    Qty
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={!draftUnlimited && draftStock !== null ? Math.max(1, draftStock) : undefined}
                    placeholder="1"
                    value={draftQty}
                    onChange={(e) => setDraftQty(e.target.value)}
                    className="w-full text-xs font-black text-slate-900 focus:outline-none mt-0.5"
                  />
                </div>

                <div
                  className={`px-2.5 py-1.5 ${
                    !canEditDraftRate ? 'bg-slate-100/90' : 'bg-white'
                  }`}
                >
                  <label className="flex items-center justify-between gap-1 text-[9.5px] font-bold text-slate-600">
                    <span>Rate (₦)</span>
                    {!canEditDraftRate && (
                      <span className="inline-flex items-center gap-0.5 text-[8.5px] font-black text-slate-500 uppercase">
                        <Lock className="w-2.5 h-2.5" />
                        <span>Locked</span>
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    placeholder={canEditDraftRate ? '0.00' : 'Select product'}
                    value={draftRateNum > 0 ? String(draftRateNum) : canEditDraftRate ? draftRate : ''}
                    readOnly={!canEditDraftRate}
                    disabled={!canEditDraftRate}
                    onChange={(e) => {
                      if (!canEditDraftRate) return;
                      setDraftRate(e.target.value);
                    }}
                    className={`w-full text-xs font-black focus:outline-none mt-0.5 ${
                      !canEditDraftRate
                        ? 'bg-transparent text-slate-700 cursor-not-allowed select-none'
                        : 'text-slate-900'
                    }`}
                  />
                </div>
              </div>

              {/* Row: Product Type [READ-ONLY for customers & shop products] & Description [LOCKED] */}
              {(() => {
                const canEditDraftProductType = Boolean(
                  isOwnerViewing && !isDraftShopProduct && canEditDraftDesc
                );
                const resolvedDisplayType =
                  (allowedProductTypes.includes(draftProductType)
                    ? draftProductType
                    : allowedProductTypes.includes(draftUnit)
                    ? draftUnit
                    : draftProductType || draftUnit || '') || '';
                const readOnlyTypeText = resolvedDisplayType
                  ? resolvedDisplayType === 'Bag' && draftBagWeight
                    ? `${resolvedDisplayType} • ${draftBagWeight}`
                    : resolvedDisplayType
                  : 'Auto-filled from shop';
                return (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <div
                        className={`border border-purple-200 rounded-xl px-2.5 py-1.5 ${
                          !canEditDraftProductType ? 'bg-slate-100/90' : 'bg-white'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-1 text-[9.5px] font-bold text-slate-600">
                          <span className="truncate">Product Type</span>
                          {!canEditDraftProductType && (
                            <Lock className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                          )}
                        </label>
                        {canEditDraftProductType ? (
                          <select
                            value={
                              allowedProductTypes.includes(draftProductType)
                                ? draftProductType
                                : allowedProductTypes.includes(draftUnit)
                                ? draftUnit
                                : ''
                            }
                            onChange={(e) => {
                              const nextType = e.target.value;
                              setDraftProductType(nextType);
                              setDraftUnit(nextType);
                              if (nextType !== 'Bag') setDraftBagWeight('');
                              if (nextType !== 'Plastic Jerrycan') setDraftJerrycanSize('');
                            }}
                            className="w-full text-xs font-semibold bg-transparent text-slate-900 focus:outline-none mt-0.5 cursor-pointer"
                          >
                            <option value="">-- Select Type --</option>
                            {allowedProductTypes.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="w-full text-xs font-semibold text-slate-500 mt-0.5 truncate select-none pointer-events-none">
                            {readOnlyTypeText}
                          </p>
                        )}
                      </div>

                      <div
                        className={`border border-purple-200 rounded-xl px-2.5 py-1.5 ${
                          !canEditDraftDesc ? 'bg-slate-100/90' : 'bg-white'
                        }`}
                      >
                        <label className="flex items-center justify-between gap-1 text-[9.5px] font-bold text-slate-600">
                          <span>Description</span>
                          {!canEditDraftDesc && (
                            <Lock className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                          )}
                        </label>
                        <input
                          type="text"
                          placeholder={canEditDraftDesc ? 'Service details...' : 'Auto-filled from shop'}
                          value={draftDesc}
                          readOnly={!canEditDraftDesc}
                          disabled={!canEditDraftDesc}
                          onChange={(e) => {
                            if (!canEditDraftDesc) return;
                            setDraftDesc(e.target.value);
                          }}
                          className={`w-full text-xs font-semibold placeholder-slate-400 focus:outline-none mt-0.5 ${
                            !canEditDraftDesc
                              ? 'bg-transparent text-slate-600 cursor-not-allowed select-none'
                              : 'text-slate-900'
                          }`}
                        />
                      </div>
                    </div>

                    {/* Conditional Bag Size selector ONLY for merchant custom service items */}
                    {canEditDraftProductType &&
                      draftProductType === 'Bag' &&
                      allowedProductTypes.includes('Bag') && (
                        <div className="bg-white border border-purple-200 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <span className="text-[9.5px] font-bold text-slate-600 shrink-0">
                            Bag Size:
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {['50kg', '25kg', '10kg', '5kg', '1kg'].map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() => setDraftBagWeight(sz)}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer transition ${
                                  draftBagWeight === sz
                                    ? 'bg-[#7C3AED] text-white border-[#7C3AED]'
                                    : 'bg-purple-50 text-purple-900 border-purple-200 hover:border-purple-400'
                                }`}
                              >
                                {sz}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                  </>
                );
              })()}

              {/* Instant Item Subtotal Pill for Active Draft Item */}
              {activeDraftSubtotal > 0 && (
                <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-purple-100/70 border border-purple-200 text-[11px]">
                  <span className="font-bold text-purple-900 truncate">
                    {draftName} ({draftQtyNum} × ₦{draftRateNum.toLocaleString('en-NG')})
                  </span>
                  <span className="font-black text-[#7C3AED] shrink-0 tabular-nums">
                    Item Subtotal: ₦{activeDraftSubtotal.toLocaleString('en-NG')}
                  </span>
                </div>
              )}

              {isDraftShopProduct && isOwnerViewing && (
                <p className="text-[9.5px] text-slate-500 flex items-center gap-1 px-0.5">
                  <Lock className="w-2.5 h-2.5 shrink-0 text-slate-400" />
                  <span>Rate &amp; Description are locked to your Shop product. To change price, edit in My Shop &gt; Products.</span>
                </p>
              )}
            </div>

            <div className="flex items-center justify-between text-xs font-black text-slate-900 px-0.5">
              <span className="text-slate-600 font-bold">Total Items Subtotal:</span>
              <span className="text-[#7C3AED] text-sm tabular-nums">
                Subtotal: ₦{subtotal.toLocaleString('en-NG')}
              </span>
            </div>
          </div>

          {/* SECTION 3: DELIVERY OPTION (3 Options) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-[#7C3AED]">
                3. DELIVERY OPTION
              </h4>
              {resolvedShopSellingLocation && (
                <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-slate-500">
                  <MapPin className="w-3 h-3 text-[#7C3AED]" />
                  <span>Shop: {resolvedShopSellingLocation}</span>
                </span>
              )}
            </div>

            <div className="space-y-2 text-xs">
              {/* OPTION 1: NAZNET DELIVERY — ONLY shown when shop is Available In State = customer's state (or Nationwide) */}
              {naznetDeliveryAllowed ? (
                <label
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                    deliveryOption === 'naznet_delivery'
                      ? 'bg-[#F9F5FF] border-[#7C3AED] ring-1 ring-[#7C3AED]/20'
                      : 'bg-white border-purple-200'
                  }`}
                >
                  <input
                    type="radio"
                    name="invoice_delivery_option"
                    checked={deliveryOption === 'naznet_delivery'}
                    onChange={() => setDeliveryOption('naznet_delivery')}
                    className="mt-0.5 accent-[#7C3AED]"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-slate-900 leading-snug">
                        {DELIVERY_OPTION_LABELS.naznet_delivery}
                      </span>
                      <span className="text-[11px] font-black text-[#7C3AED] shrink-0 tabular-nums">
                        {naznetDeliveryBreakdown.totalFee > 0
                          ? `₦${naznetDeliveryBreakdown.totalFee.toLocaleString('en-NG')}`
                          : 'Auto'}
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-slate-500 flex items-center gap-1 mt-0.5">
                      <Truck className="w-3 h-3 text-[#7C3AED]" />
                      <span>
                        {deliveryScope === 'nationwide'
                          ? `Nationwide rate (${resolvedShopPhysicalState || 'Shop'} → ${customerState})`
                          : `In State rate (${customerState})`}
                      </span>
                    </span>

                    {deliveryOption === 'naznet_delivery' && (
                      <div className="mt-2 p-2 rounded-xl bg-white border border-purple-200 space-y-1">
                        {naznetDeliveryBreakdown.lines.length > 0 ? (
                          <>
                            {naznetDeliveryBreakdown.lines.map((b, idx) => (
                              <div
                                key={`${b.name}_${idx}`}
                                className="flex items-center justify-between gap-2 text-[10.5px]"
                              >
                                <span className="text-slate-600 truncate">
                                  {b.qty} × {b.name} ({b.rateLabel} • {deliveryScopeLabel} @ ₦{b.unitRate.toLocaleString('en-NG')})
                                </span>
                                <span className="font-black text-slate-900 tabular-nums shrink-0">
                                  ₦{b.lineFee.toLocaleString('en-NG')}
                                </span>
                              </div>
                            ))}
                            <div className="pt-1 mt-1 border-t border-purple-100 flex items-center justify-between text-[11px] font-black text-[#7C3AED]">
                              <span>Delivery ({deliveryScopeLabel}):</span>
                              <span className="tabular-nums">
                                ₦{naznetDeliveryBreakdown.totalFee.toLocaleString('en-NG')}
                              </span>
                            </div>
                          </>
                        ) : (
                          <p className="text-[10px] text-slate-500">
                            Add an item above to calculate automatic Naznet Delivery ({deliveryScopeLabel}) charges.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </label>
              ) : (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[10.5px] text-slate-500 flex items-start gap-2">
                  <Truck className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    Naznet Market Delivery is only available in <strong>{resolvedShopSellingLocation || shop.state || 'the shop state'}</strong>. Change Customer State above or choose Pickup / Shop&apos;s Riders below.
                  </span>
                </div>
              )}

              {/* OPTION 2: PICKUP YOURSELF (FREE) */}
              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                  deliveryOption === 'pickup'
                    ? 'bg-[#F9F5FF] border-[#7C3AED] ring-1 ring-[#7C3AED]/20'
                    : 'bg-white border-purple-200'
                }`}
              >
                <input
                  type="radio"
                  name="invoice_delivery_option"
                  checked={deliveryOption === 'pickup'}
                  onChange={() => setDeliveryOption('pickup')}
                  className="mt-0.5 accent-[#7C3AED]"
                />
                <div className="flex-1">
                  <span className="font-bold text-slate-900 block leading-snug">
                    {DELIVERY_OPTION_LABELS.pickup}
                  </span>
                  <span className="text-[10.5px] font-bold text-emerald-600 block">
                    FREE - ₦0 Delivery Fee (Collect yourself or send someone with Escrow Code)
                  </span>
                </div>
              </label>

              {/* OPTION 3: CONTACT SHOP'S RIDERS */}
              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                  deliveryOption === 'shop_rider'
                    ? 'bg-[#F9F5FF] border-[#7C3AED] ring-1 ring-[#7C3AED]/20'
                    : 'bg-white border-purple-200'
                }`}
              >
                <input
                  type="radio"
                  name="invoice_delivery_option"
                  checked={deliveryOption === 'shop_rider'}
                  onChange={() => setDeliveryOption('shop_rider')}
                  className="mt-0.5 accent-[#7C3AED]"
                />
                <div className="flex-1">
                  <span className="font-bold text-slate-900 block leading-snug">
                    {DELIVERY_OPTION_LABELS.shop_rider}
                  </span>
                  <span className="text-[10.5px] font-semibold text-purple-700 flex items-center gap-1 mt-0.5">
                    <Truck className="w-3 h-3 shrink-0" />
                    <span>₦0 on Naznet — View shop&apos;s riders &amp; pay rider directly after purchase</span>
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* SECTION 4: PAYMENT & EXTRAS */}
          <div className="space-y-2.5">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-[#7C3AED]">
              4. PAYMENT &amp; EXTRAS
            </h4>

            {/* Seller-only Discount & Deposit inputs (completely hidden from Buyers) */}
            {isOwnerViewing && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[9.5px] font-bold text-[#7C3AED] uppercase tracking-wide">
                    Seller Private Calculation
                  </span>
                  <span className="text-[9px] font-semibold text-slate-400">
                    Hidden from Buyer
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                      Discount (₦)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="₦0"
                      value={discountInput}
                      onChange={(e) => setDiscountInput(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs font-bold focus:outline-none focus:border-[#7C3AED]"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                      Amount Paid / Deposit (₦)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="₦0"
                      value={amountPaidInput}
                      onChange={(e) => setAmountPaidInput(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs font-bold focus:outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Payment Method: ONLY Escrow Protected (Locked) */}
            <div className="space-y-1.5">
              <label className="block text-[10.5px] font-bold text-slate-700">
                Payment Method
              </label>
              <div className="w-full py-2.5 px-3 rounded-xl bg-[#7C3AED] text-white border border-[#7C3AED] flex items-center justify-between gap-2 shadow-xs">
                <span className="flex items-center gap-2 text-xs font-black">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-300" />
                  <span>Escrow Protected</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 text-[9.5px] font-bold text-purple-100">
                  <CheckCircle2 className="w-3 h-3 text-emerald-300" />
                  <span>Selected</span>
                </span>
              </div>
              <p className="text-[10.5px] font-semibold text-emerald-700 flex items-center gap-1.5 px-0.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                <span>100% Escrow Protected - Your money is safe until you confirm delivery</span>
              </p>
            </div>

            <div>
              <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                Note / Remark (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Pack carefully or specify color/size"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs focus:outline-none focus:border-[#7C3AED]"
              />
            </div>

            {/* Light Purple Summary Box */}
            <div className="bg-[#F9F5FF] border border-purple-200 rounded-2xl p-3 space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal (Items):</span>
                <span className="font-bold text-slate-900">
                  ₦{subtotal.toLocaleString('en-NG')}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  {deliveryOption === 'naznet_delivery' && effectiveDeliveryFee > 0
                    ? `Delivery (${deliveryScopeLabel}):`
                    : `Delivery (${DELIVERY_OPTION_SHORT_LABELS[deliveryOption]}):`}
                </span>
                <span className="font-bold text-emerald-700">
                  {deliveryOption === 'naznet_delivery' && effectiveDeliveryFee > 0
                    ? `₦${effectiveDeliveryFee.toLocaleString('en-NG')}`
                    : deliveryOption === 'shop_rider'
                    ? '₦0 (Pay Rider Directly)'
                    : 'FREE'}
                </span>
              </div>
              {isOwnerViewing && (
                <div className="flex justify-between text-slate-600">
                  <span>Discount (Seller Only):</span>
                  <span className="font-bold text-rose-600">
                    -₦{discountAmount.toLocaleString('en-NG')}
                  </span>
                </div>
              )}
              {effectiveBuyerFee > 0 && (
                <div className="flex justify-between text-slate-700">
                  <span>Naznet Service Fee (Buyer):</span>
                  <span className="font-bold text-[#7C3AED]">
                    ₦{effectiveBuyerFee.toLocaleString('en-NG')}
                  </span>
                </div>
              )}
              <div className="pt-1.5 border-t border-purple-200 flex justify-between items-center text-sm font-black text-slate-900">
                <span>Total to Pay:</span>
                <span className="text-[#7C3AED] text-base">
                  ₦{grandTotal.toLocaleString('en-NG')}
                </span>
              </div>
              {((deliveryOption === 'naznet_delivery' && effectiveDeliveryFee > 0) ||
                effectiveBuyerFee > 0) && (
                <div className="mt-1 p-2 rounded-xl bg-white border border-purple-200/80 space-y-0.5 text-[11px]">
                  <div className="flex justify-between font-bold text-emerald-700">
                    <span>Shop Earnings (Items):</span>
                    <span>
                      ₦
                      {Math.max(
                        0,
                        grandTotal - effectiveDeliveryFee - effectiveBuyerFee
                      ).toLocaleString('en-NG')}
                    </span>
                  </div>
                  {deliveryOption === 'naznet_delivery' && effectiveDeliveryFee > 0 && (
                    <div className="flex justify-between font-bold text-[#7C3AED]">
                      <span>Naznet Delivery Earnings:</span>
                      <span>₦{effectiveDeliveryFee.toLocaleString('en-NG')}</span>
                    </div>
                  )}
                  {effectiveBuyerFee > 0 && (
                    <div className="flex justify-between font-bold text-[#7C3AED]">
                      <span>Buyer Fee (to Naznet):</span>
                      <span>₦{effectiveBuyerFee.toLocaleString('en-NG')}</span>
                    </div>
                  )}
                </div>
              )}
              {isOwnerViewing && (
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>Amount Paid / Deposit (Seller Only):</span>
                  <span className="font-bold text-slate-900">
                    ₦{amountPaid.toLocaleString('en-NG')}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-xs font-black">
                <span>BALANCE DUE:</span>
                {balanceDue <= 0 && grandTotal > 0 ? (
                  <span className="text-emerald-600">PAID ✓</span>
                ) : (
                  <span className="text-rose-600">
                    ₦{balanceDue.toLocaleString('en-NG')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 5: FIXED BOTTOM FOOTER (ALWAYS VISIBLE EVEN WHILE SCROLLING) */}
        <div className="shrink-0 bg-white border-t border-purple-200 p-3 space-y-2 shadow-[0_-4px_12px_rgba(124,58,237,0.08)]">
          {formError && (
            <div className="px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit('buy')}
            className="w-full h-[52px] rounded-[12px] bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:brightness-110 active:scale-[0.99] text-white font-black text-xs shadow-lg shadow-purple-700/30 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span>
                🧾 Create Invoice &amp; Buy Now - ₦{grandTotal.toLocaleString('en-NG')}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => handleSubmit('draft')}
            className="w-full py-2 rounded-[10px] bg-white border border-purple-300 hover:bg-purple-50 text-[#7C3AED] font-bold text-xs flex items-center justify-center transition cursor-pointer disabled:opacity-60"
          >
            Save as Draft
          </button>
        </div>
      </div>

      {/* Red Insufficient Main Wallet Balance Modal */}
      {insufficientWalletModal && (
        <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-[88%] max-w-sm bg-white rounded-2xl border-2 border-rose-500 shadow-2xl overflow-hidden">
            <div className="bg-rose-600 text-white px-4 py-3 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h4 className="text-sm font-black">Insufficient Balance</h4>
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-800">
              <p className="font-bold text-rose-700 leading-relaxed">
                Your Main Wallet: ₦
                {insufficientWalletModal.currentBalance.toLocaleString('en-NG')}, Needed: ₦
                {insufficientWalletModal.neededAmount.toLocaleString('en-NG')}
              </p>
              <p className="text-[11px] text-slate-500">
                Invoice payments are protected by Naznet Escrow and deducted from your Main Wallet. Fund your Main Wallet to continue.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setInsufficientWalletModal(null);
                    onClose();
                    if (onNavigateFundWallet) {
                      onNavigateFundWallet();
                    } else {
                      navigateTo('fund_wallet');
                    }
                  }}
                  className="py-2.5 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Fund Wallet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInsufficientWalletModal(null)}
                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
