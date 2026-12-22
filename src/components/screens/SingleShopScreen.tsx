import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import {
  ArrowLeft,
  Share2,
  Phone,
  CheckCircle2,
  ShieldCheck,
  Lock,
  Star,
  MapPin,
  Search,
  X,
  Plus,
  Minus,
  ShoppingCart,
  MessageCircle,
  Package,
  Store,
  Building2,
  Factory,
  Sprout,
  LayoutDashboard,
  UserCheck,
  Calendar,
  ZoomIn,
  ZoomOut,
  Wallet,
  Sparkles,
  Send,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Truck,
  Tag,
  User,
  Upload,
  Globe,
} from 'lucide-react';
import {
  getSingleShopTarget,
  SingleShopTarget,
  setMarketInitialView,
  mergeProductWithSupplement,
  uploadShopDocumentToSupabase,
  saveShopDocumentUrlToSupabase,
} from '../../lib/nigeriaDirectory';
import {
  BusinessCategoryLabel,
  normalizeBusinessCategory,
  getBusinessCategoryTheme,
  formatRcNumberDisplay,
  resolveShopBusinessCategory,
  resolveShopCacRcNumber,
} from '../../lib/businessCategories';
import { resolveShopPhotoFields } from '../../lib/shopInvoices';
import {
  isSamePhone,
  SELF_PURCHASE_TOAST_MESSAGE,
} from '../../lib/ordersEscrow';
import {
  MarketProduct,
  addToMarketCart,
  getMarketCart,
} from '../../utils/marketStorage';
import { getCurrentNaznetUser } from '../../utils/userStorage';
import {
  getCategoryPlaceholderImage,
  isServiceCategory,
  normalizeMarketCategory,
} from '../../data/productCategories';
import {
  getDefaultProductTypeForCategory,
  sanitizeProductTypeForCategory,
} from '../../lib/deliverySettings';
import { CreateInvoiceModal } from '../modals/CreateInvoiceModal';
import {
  getThumbnailImageUrl,
  getDetailImageUrl,
  handleOptimizedImageError,
  getCachedValue,
  setCachedValue,
} from '../../lib/imageOptimization';

import {
  computeProductStockMetrics,
  buildOversellErrorMessage,
} from '../../lib/shopInventory';
import { buildAppLink } from '../../config/appUrl';
import {
  formatSellingLocationBadge,
  isNationwideSellingLocation,
  resolveProductSellingLocation,
  resolveShopSellingLocation,
} from '../../lib/sellingLocation';
import { isUserAuthenticated, savePostLoginRedirect } from '../../utils/platform';
import { getShopClosedMeta } from '../../lib/shopStatus';

const SHOP_PRODUCTS_PAGE_SIZE = 20;
const SHOP_PRODUCT_LIST_COLUMNS =
  'id, shop_id, name, price, old_price, discount_percent, image_url, images, category, sub_category, productType, product_type, bagWeight, bag_weight, jerrycanSize, jerrycan_size, condition, stock, reserved_stock, unlimited_stock, negotiable, location_state, location_market, sellingLocation, selling_location, created_at';
const SHOP_PRODUCT_LIST_FALLBACK_COLUMNS =
  'id, shop_id, name, price, old_price, discount_percent, image_url, images, category, sub_category, condition, stock, unlimited_stock, negotiable, location_state, location_market, created_at';

export interface SingleShopScreenProps {
  forcedCategory?: BusinessCategoryLabel;
}

interface ShopDetailsState {
  shopId: string;
  name: string;
  businessCategory: BusinessCategoryLabel;
  cacRcNumber: string;
  ownerId: string | null;
  ownerName: string;
  ownerPhotoUrl: string | null;
  logoUrl: string | null;
  cacCertificateUrl: string | null;
  cacVerified: boolean;
  stallNumber: string;
  marketName: string;
  state: string;
  city: string;
  sellingLocation: string;
  phone: string;
  description: string;
  rating: number;
  isVerified: boolean;
  isOpen: boolean;
  closedAt: string | null;
  closedReason: string | null;
  createdAt: string | null;
}

const FALLBACK_PRODUCT_IMG =
  'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=800&auto=format&fit=crop&q=80';

function formatNigeriaWhatsApp(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234')) return digits;
  if (digits.startsWith('0')) return `234${digits.slice(1)}`;
  return `234${digits}`;
}

export const SingleShopScreen: React.FC<SingleShopScreenProps> = ({ forcedCategory }) => {
  const { navigateTo, user } = useApp();
  const [target] = useState<SingleShopTarget | null>(() => getSingleShopTarget());

  const currentUser = getCurrentNaznetUser();
  const buyerCartId = currentUser?.phone || currentUser?.id || currentUser?.accountNumber || user?.id;

  const initialCategory: BusinessCategoryLabel = forcedCategory
    ? normalizeBusinessCategory(forcedCategory)
    : normalizeBusinessCategory(target?.businessCategory || user?.businessCategory);

  const [shop, setShop] = useState<ShopDetailsState>(() => ({
    shopId: target?.shopId || '',
    name: target?.shopName || 'Naznet Verified Shop',
    businessCategory: initialCategory,
    cacRcNumber: String(target?.cacRcNumber || '').trim(),
    ownerId: target?.ownerId || null,
    ownerName: target?.ownerName || 'Verified Merchant',
    ownerPhotoUrl: target?.ownerPhotoUrl || null,
    logoUrl: target?.logoUrl || null,
    cacCertificateUrl: target?.cacCertificateUrl || null,
    cacVerified: Boolean(target?.cacVerified),
    stallNumber: target?.stallNumber || '',
    marketName: target?.marketName || '',
    state: target?.state || 'Nigeria',
    city: target?.city || '',
    sellingLocation: target?.sellingLocation || resolveShopSellingLocation({ id: target?.shopId, owner_id: target?.ownerId }, target?.state || ''),
    phone: target?.phone || '',
    description: target?.description || target?.businessType || '',
    rating: Number(target?.rating || 4.9),
    isVerified: target?.isVerified !== false,
    isOpen: true,
    closedAt: null,
    closedReason: null,
    createdAt: target?.createdAt || null,
  }));

  const [products, setProducts] = useState<MarketProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [rowQuantities, setRowQuantities] = useState<Record<string, number>>({});
  const [cartCount, setCartCount] = useState<number>(() =>
    getMarketCart(buyerCartId).reduce((sum, item) => sum + item.quantity, 0)
  );
  const [toast, setToast] = useState<string | null>(null);

  // Modals
  const [photoViewer, setPhotoViewer] = useState<{
    title: string;
    url: string | null;
    type: 'logo' | 'owner' | 'cac' | 'product';
    cacVerified?: boolean;
    galleryUrls?: string[];
    galleryIndex?: number;
  } | null>(null);
  const [cacZoom, setCacZoom] = useState<number>(1);
  const [selectedProduct, setSelectedProduct] = useState<MarketProduct | null>(null);
  const [detailImageIdx, setDetailImageIdx] = useState<number>(0);
  const [detailQty, setDetailQty] = useState<number>(1);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);
  const [chatInput, setChatInput] = useState<string>('');
  const [chatSentNote, setChatSentNote] = useState<string | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState<boolean>(false);
  const [uploadingCacInline, setUploadingCacInline] = useState<boolean>(false);
  const [hasMoreProducts, setHasMoreProducts] = useState<boolean>(false);
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState<boolean>(false);
  const [productsOffset, setProductsOffset] = useState<number>(0);
  const loadedShopIdRef = React.useRef<string>('');
  const touchStartXRef = React.useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2500);
  }, []);

  const syncCartCount = useCallback(() => {
    const c = getMarketCart(buyerCartId);
    setCartCount(c.reduce((sum, item) => sum + item.quantity, 0));
  }, [buyerCartId]);

  useEffect(() => {
    syncCartCount();
    const onCartUpdate = () => syncCartCount();
    window.addEventListener('naznet_market_cart_updated', onCartUpdate);
    return () => window.removeEventListener('naznet_market_cart_updated', onCartUpdate);
  }, [syncCartCount]);

  const mapShopProductRow = useCallback(
    (
      rawProd: any,
      shopMeta: {
        shopId: string;
        name: string;
        ownerId: string | null;
        marketName: string;
        state: string;
        sellingLocation?: string;
        phone: string;
        stallNumber: string;
      }
    ): MarketProduct => {
      const p = mergeProductWithSupplement(rawProd);
      const price = Number(p.price || 0);
      const oldPriceVal = Number(p.old_price || p.original_price || 0);
      const hasDiscount = oldPriceVal > price && price > 0;
      const discountPct =
        Number(p.discount_percent || 0) > 0
          ? Number(p.discount_percent)
          : hasDiscount
          ? Math.round(((oldPriceVal - price) / oldPriceVal) * 100)
          : 0;
      const cat = normalizeMarketCategory(p.category, p.name, shop.description);
      const serviceFlag = isServiceCategory(cat);
      const unlimitedFlag = Boolean(p.unlimited_stock) || serviceFlag;
      const rawImages = Array.isArray(p.images)
        ? p.images.filter((u: unknown) => typeof u === 'string' && u.trim().length > 0)
        : [];
      const resolvedImages =
        rawImages.length > 0
          ? rawImages
          : p.image_url
          ? [p.image_url]
          : [getCategoryPlaceholderImage(cat)];

      return {
        id: p.id,
        name: p.name || 'Unnamed Product',
        category: cat,
        subCategory: p.sub_category || undefined,
        brand: p.brand || undefined,
        condition: p.condition || 'New',
        size: p.size || undefined,
        color: p.color || undefined,
        cost: Math.round(price * 0.8),
        price: hasDiscount ? oldPriceVal : price,
        oldPrice: hasDiscount ? oldPriceVal : undefined,
        discount: discountPct,
        finalPrice: price,
        stock: unlimitedFlag
          ? 999
          : computeProductStockMetrics(p).availableStock,
        physicalStock: unlimitedFlag
          ? 999
          : computeProductStockMetrics(p).stock,
        reservedStock: unlimitedFlag
          ? 0
          : computeProductStockMetrics(p).reservedStock,
        outOfStock: Boolean(
          rawProd?.is_out_of_stock ||
            rawProd?.out_of_stock ||
            p?.is_out_of_stock ||
            p?.out_of_stock
        ),
        unlimitedStock: unlimitedFlag,
        isService: serviceFlag,
        sold: 0,
        rating: 4.9,
        images: resolvedImages,
        description:
          p.description ||
          `${p.name} sold by ${shopMeta.name} (${shopMeta.marketName || shopMeta.state}).`,
        deliveryFee:
          p.delivery_fee !== undefined && p.delivery_fee !== null
            ? Number(p.delivery_fee)
            : undefined,
        deliveryType: p.delivery_type || undefined,
        negotiable: Boolean(p.negotiable),
        warranty: p.warranty || undefined,
        returnPolicy: p.return_policy || '7 Days Return if not as described',
        tags:
          typeof p.tags === 'string'
            ? p.tags
            : Array.isArray(p.tags)
            ? p.tags.join(', ')
            : undefined,
        locationState: p.location_state || shopMeta.state,
        locationMarket: p.location_market || shopMeta.marketName,
        sellingLocation: resolveProductSellingLocation(
          p,
          { id: shopMeta.shopId, owner_id: shopMeta.ownerId, sellingLocation: shopMeta.sellingLocation },
          shopMeta.sellingLocation || p.location_state || shopMeta.state
        ),
        productType: p.productType || p.product_type || undefined,
        bagWeight: p.bagWeight || p.bag_weight || undefined,
        jerrycanSize: p.jerrycanSize || p.jerrycan_size || undefined,
        status: 'active',
        createdAt: p.created_at || new Date().toISOString(),
        merchantId: shopMeta.shopId,
        sellerOwnerId: shopMeta.ownerId ? String(shopMeta.ownerId) : undefined,
        merchantShopName: shopMeta.name,
        merchantLocation: [p.location_market || shopMeta.marketName, p.location_state || shopMeta.state]
          .filter(Boolean)
          .join(', '),
        merchantPhone: shopMeta.phone,
        pickupAddress: [shopMeta.stallNumber, shopMeta.marketName, shopMeta.state]
          .filter(Boolean)
          .join(', '),
      };
    },
    []
  );

  const fetchShopProductsPage = useCallback(
    async (
      shopMeta: {
        shopId: string;
        name: string;
        ownerId: string | null;
        marketName: string;
        state: string;
        sellingLocation?: string;
        phone: string;
        stallNumber: string;
      },
      offset: number,
      append: boolean,
      liveSearch?: string
    ) => {
      if (!shopMeta.shopId) {
        if (!append) setProducts([]);
        setHasMoreProducts(false);
        return;
      }

      if (append) {
        setIsLoadingMoreProducts(true);
      }

      try {
        let query = supabase
          .from('products')
          .select(SHOP_PRODUCT_LIST_COLUMNS)
          .eq('shop_id', shopMeta.shopId)
          .order('created_at', { ascending: false })
          .range(offset, offset + SHOP_PRODUCTS_PAGE_SIZE - 1);

        const qTrim = (liveSearch ?? '').trim();
        if (qTrim) {
          query = query.ilike('name', `%${qTrim}%`);
        }

        let { data: prodRows, error: prodErr } = await query;
        if (prodErr) {
          // Schema-adaptive fallback 1 (without reserved_stock if not yet migrated)
          let fb1 = supabase
            .from('products')
            .select(SHOP_PRODUCT_LIST_FALLBACK_COLUMNS)
            .eq('shop_id', shopMeta.shopId)
            .order('created_at', { ascending: false })
            .range(offset, offset + SHOP_PRODUCTS_PAGE_SIZE - 1);
          if (qTrim) {
            fb1 = fb1.ilike('name', `%${qTrim}%`);
          }
          const fb1Res = await fb1;
          if (!fb1Res.error) {
            prodRows = fb1Res.data as any;
          } else {
            // Schema-adaptive minimal fallback
            let fallbackQ = supabase
              .from('products')
              .select('id, shop_id, name, price, image_url, category, stock, created_at')
              .eq('shop_id', shopMeta.shopId)
              .order('created_at', { ascending: false })
              .range(offset, offset + SHOP_PRODUCTS_PAGE_SIZE - 1);
            if (qTrim) {
              fallbackQ = fallbackQ.ilike('name', `%${qTrim}%`);
            }
            const fbRes = await fallbackQ;
            prodRows = fbRes.data as any;
          }
        }

        const safeRows = Array.isArray(prodRows) ? prodRows : [];
        const mapped = safeRows.map((row: any) => mapShopProductRow(row, shopMeta));
        setHasMoreProducts(safeRows.length === SHOP_PRODUCTS_PAGE_SIZE);
        setProductsOffset(offset + safeRows.length);

        if (append) {
          setProducts((prev) => {
            const seen = new Set(prev.map((x) => String(x.id)));
            const extras = mapped.filter((x) => !seen.has(String(x.id)));
            return [...prev, ...extras];
          });
        } else {
          setProducts(mapped);
        }

        if (!qTrim && !append) {
          setCachedValue(`shop_products_${shopMeta.shopId}`, {
            items: mapped,
            hasMore: safeRows.length === SHOP_PRODUCTS_PAGE_SIZE,
            offset: safeRows.length,
          }, 300_000);
        }
      } catch (err) {
        console.warn('SingleShopScreen products page error:', err);
      } finally {
        setIsLoadingMoreProducts(false);
      }
    },
    [mapShopProductRow]
  );

  // Load Shop Info ONCE (cached in memory across tab switches) + First 20 Products
  const loadShopAndProducts = useCallback(async () => {
    const cacheKey = `shop_profile_${target?.shopId || target?.shopName || target?.ownerId || user?.id || 'default'}_${forcedCategory || 'auto'}`;
    const cachedProfile = getCachedValue<ShopDetailsState>(cacheKey);

    if (cachedProfile && cachedProfile.shopId) {
      setShop(cachedProfile);
      loadedShopIdRef.current = cachedProfile.shopId;
      const cachedProds = getCachedValue<{ items: MarketProduct[]; hasMore: boolean; offset: number }>(
        `shop_products_${cachedProfile.shopId}`
      );
      if (cachedProds) {
        setProducts(cachedProds.items);
        setHasMoreProducts(cachedProds.hasMore);
        setProductsOffset(cachedProds.offset);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      await fetchShopProductsPage(cachedProfile, 0, false);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      let resolvedShopRow: any = null;

      if (target?.shopId && !target.shopId.startsWith('shop_')) {
        const { data: sById } = await supabase
          .from('shops')
          .select('*')
          .eq('id', target.shopId)
          .maybeSingle();
        if (sById) resolvedShopRow = sById;
      }

      if (!resolvedShopRow && target?.shopName) {
        const { data: sByName } = await supabase
          .from('shops')
          .select('*')
          .ilike('name', target.shopName.trim())
          .maybeSingle();
        if (sByName) resolvedShopRow = sByName;
      }

      // Slug lookup fallback for direct links like /store/danhalima
      if (!resolvedShopRow && (target?.slug || target?.shopName)) {
        const normalizeSlug = (val: string) =>
          String(val || '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '');
        const wantedSlug = normalizeSlug(target?.slug || target?.shopName || '');
        if (wantedSlug) {
          const { data: allShopRows } = await supabase
            .from('shops')
            .select('*')
            .limit(200);
          const matchedBySlug = (allShopRows || []).find((row: any) => {
            const rowSlug = normalizeSlug(row?.slug || '');
            const nameSlug = normalizeSlug(row?.name || row?.shop_name || '');
            return rowSlug === wantedSlug || nameSlug === wantedSlug;
          });
          if (matchedBySlug) {
            resolvedShopRow = matchedBySlug;
          }
        }
      }

      if (!resolvedShopRow && (target?.ownerId || user?.id)) {
        const lookupOwner = target?.ownerId || user?.id;
        if (lookupOwner && /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(String(lookupOwner))) {
          const { data: sByOwner } = await supabase
            .from('shops')
            .select('*')
            .eq('owner_id', String(lookupOwner))
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (sByOwner) resolvedShopRow = sByOwner;
        }
      }

      const resolvedShopId = resolvedShopRow?.id
        ? String(resolvedShopRow.id)
        : target?.shopId && !target.shopId.startsWith('shop_')
        ? target.shopId
        : '';

      // Lookup owner full name in public.users if owner_name is empty on shop row
      let resolvedOwnerName =
        resolvedShopRow?.owner_name || target?.ownerName || '';
      const ownerUuid = resolvedShopRow?.owner_id || target?.ownerId;
      if (!resolvedOwnerName && ownerUuid) {
        try {
          const { data: ownerRow } = await supabase
            .from('users')
            .select('full_name')
            .eq('id', ownerUuid)
            .maybeSingle();
          if (ownerRow?.full_name) {
            resolvedOwnerName = String(ownerRow.full_name);
          }
        } catch {
          // ignore user lookup note
        }
      }

      const resolvedName = resolvedShopRow?.name || target?.shopName || 'Naznet Verified Shop';
      const resolvedMarket =
        resolvedShopRow?.market_name ||
        target?.marketName ||
        resolvedShopRow?.market ||
        '';
      const resolvedState = resolvedShopRow?.state || target?.state || 'Nigeria';

      const resolvedPhotos = resolveShopPhotoFields(resolvedShopRow);
      const resolvedCategory: BusinessCategoryLabel = forcedCategory
        ? normalizeBusinessCategory(forcedCategory)
        : resolveShopBusinessCategory(resolvedShopRow, target?.businessCategory);
      const resolvedRcNumber = resolveShopCacRcNumber(
        resolvedShopRow,
        target?.cacRcNumber
      );

      const closedMeta = getShopClosedMeta(resolvedShopRow);

      const nextShop: ShopDetailsState = {
        shopId: resolvedShopId || target?.shopId || '',
        name: resolvedName,
        businessCategory: resolvedCategory,
        cacRcNumber: resolvedRcNumber,
        ownerId: ownerUuid ? String(ownerUuid) : null,
        ownerName: resolvedOwnerName || 'Verified Owner',
        logoUrl: resolvedPhotos.logoUrl || target?.logoUrl || null,
        ownerPhotoUrl: resolvedPhotos.ownerPhotoUrl || target?.ownerPhotoUrl || null,
        cacCertificateUrl:
          resolvedPhotos.cacCertificateUrl || target?.cacCertificateUrl || null,
        cacVerified: Boolean(
          resolvedShopRow?.cac_verified ?? target?.cacVerified ?? false
        ),
        stallNumber:
          resolvedShopRow?.stall_number ||
          target?.stallNumber ||
          resolvedShopRow?.address ||
          '',
        marketName: resolvedMarket,
        state: resolvedState,
        city: target?.city || '',
        sellingLocation: resolveShopSellingLocation(
          resolvedShopRow,
          target?.sellingLocation || (resolvedState !== 'Nigeria' ? resolvedState : '')
        ),
        phone: resolvedShopRow?.phone || target?.phone || '',
        description:
          resolvedShopRow?.description ||
          target?.description ||
          target?.businessType ||
          'General Merchandise',
        rating: Number(target?.rating || 4.9),
        isVerified:
          resolvedShopRow?.is_approved === true ||
          String(resolvedShopRow?.status || '').toLowerCase() === 'active' ||
          target?.isVerified !== false,
        isOpen: closedMeta.isOpen,
        closedAt: closedMeta.closedAt,
        closedReason: closedMeta.closedReason,
        createdAt: resolvedShopRow?.created_at || target?.createdAt || null,
      };

      setShop(nextShop);
      loadedShopIdRef.current = resolvedShopId;
      if (resolvedShopId) {
        setCachedValue(cacheKey, nextShop, 180_000);
      }

      // Query ONLY first 20 products (skip product loading if closed for non-owner buyers)
      const isOwnerOfResolvedShop = Boolean(
        (nextShop.ownerId &&
          ((user?.id && String(user.id) === String(nextShop.ownerId)) ||
            (currentUser?.id && String(currentUser.id) === String(nextShop.ownerId)))) ||
          (nextShop.phone &&
            (isSamePhone(user?.phoneNumber, nextShop.phone) ||
              isSamePhone(currentUser?.phone, nextShop.phone)))
      );
      if (closedMeta.isOpen || isOwnerOfResolvedShop) {
        await fetchShopProductsPage(nextShop, 0, false);
      } else {
        setProducts([]);
      }
    } catch (err) {
      console.warn('SingleShopScreen load error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [target, forcedCategory, user?.id, user?.phoneNumber, currentUser?.id, currentUser?.phone, fetchShopProductsPage]);

  // Initial load ONCE per shop (NEVER re-fetch Shop row on every search keystroke!)
  useEffect(() => {
    loadShopAndProducts();
  }, [loadShopAndProducts]);

  // Live refresh store products immediately when escrow completes, seller updates stock, or shop open/close changes
  useEffect(() => {
    const onStockOrMarketUpdated = () => {
      if (shop.shopId) {
        fetchShopProductsPage(shop, 0, false, searchQuery);
      } else {
        loadShopAndProducts();
      }
    };
    const onShopStatusUpdated = () => {
      loadShopAndProducts();
    };
    window.addEventListener('naznet_market_updated', onStockOrMarketUpdated);
    window.addEventListener('naznet_shop_products_updated', onStockOrMarketUpdated);
    window.addEventListener('naznet_shop_status_updated', onShopStatusUpdated);
    return () => {
      window.removeEventListener('naznet_market_updated', onStockOrMarketUpdated);
      window.removeEventListener('naznet_shop_products_updated', onStockOrMarketUpdated);
      window.removeEventListener('naznet_shop_status_updated', onShopStatusUpdated);
    };
  }, [shop, searchQuery, fetchShopProductsPage, loadShopAndProducts]);

  // Fetch full product details (description, warranty, delivery) ONLY when user taps a product
  const handleOpenProductDetail = useCallback(
    async (prod: MarketProduct, initialQty: number) => {
      setSelectedProduct(prod);
      setDetailImageIdx(0);
      setDetailQty(Math.max(1, initialQty || 1));

      const detailCacheKey = `product_detail_${prod.id}`;
      const cachedDetail = getCachedValue<Partial<MarketProduct>>(detailCacheKey);
      if (cachedDetail) {
        setSelectedProduct((curr) =>
          curr && String(curr.id) === String(prod.id) ? { ...curr, ...cachedDetail } : curr
        );
        return;
      }

      try {
        const { data: fullRow } = await supabase
          .from('products')
          .select('id, description, warranty, return_policy, delivery_fee, delivery_type, brand, size, color, tags, images')
          .eq('id', String(prod.id))
          .maybeSingle();
        if (fullRow) {
          const patch: Partial<MarketProduct> = {
            description: fullRow.description || prod.description,
            warranty: fullRow.warranty || prod.warranty,
            returnPolicy: fullRow.return_policy || prod.returnPolicy,
            deliveryFee:
              fullRow.delivery_fee !== undefined && fullRow.delivery_fee !== null
                ? Number(fullRow.delivery_fee)
                : prod.deliveryFee,
            deliveryType: fullRow.delivery_type || prod.deliveryType,
            brand: fullRow.brand || prod.brand,
            size: fullRow.size || prod.size,
            color: fullRow.color || prod.color,
            tags:
              typeof fullRow.tags === 'string'
                ? fullRow.tags
                : Array.isArray(fullRow.tags)
                ? fullRow.tags.join(', ')
                : prod.tags,
            images:
              Array.isArray(fullRow.images) && fullRow.images.length > 0
                ? fullRow.images.filter((u: unknown) => typeof u === 'string' && u.trim().length > 0)
                : prod.images,
          };
          setCachedValue(detailCacheKey, patch, 300_000);
          setSelectedProduct((curr) =>
            curr && String(curr.id) === String(prod.id) ? { ...curr, ...patch } : curr
          );
        }
      } catch {
        // ignore optional detail enrichment
      }
    },
    []
  );

  // Distinct categories present ONLY in THIS shop (always full canonical names)
  const shopCategories = useMemo(() => {
    const cats = Array.from(
      new Set(products.map((p) => normalizeMarketCategory(p.category, p.name, shop.description)))
    );
    return ['All', ...cats];
  }, [products, shop.description]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      // Hide out-of-stock products in buyer-facing shop view
      const isUnlim =
        Boolean(p.unlimitedStock) ||
        Boolean(p.isService) ||
        isServiceCategory(p.category);
      if (!isUnlim) {
        const availStock = Number(p.stock ?? 0);
        const physStock =
          p.physicalStock !== undefined ? Number(p.physicalStock) : availStock;
        if (availStock <= 0 || physStock <= 0 || Boolean(p.outOfStock)) {
          return false;
        }
      }
      if (selectedCategory !== 'All' && normalizeMarketCategory(p.category, p.name, shop.description) !== selectedCategory) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, selectedCategory, searchQuery]);

  const handleBack = () => {
    navigateTo(target?.returnTo || 'explore_nigeria');
  };

  const categoryTheme = getBusinessCategoryTheme(forcedCategory || shop.businessCategory);
  const rcDisplayText = formatRcNumberDisplay(shop.cacRcNumber);
  const CategoryIcon =
    categoryTheme.category === 'Company'
      ? Building2
      : categoryTheme.category === 'Factory'
      ? Factory
      : categoryTheme.category === 'Farm'
      ? Sprout
      : Store;

  const handleShareShop = async () => {
    const slug = shop.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const shareUrl = buildAppLink(`/store/${slug}`);
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${shop.name} on Naznet Market`,
          text: `Shop from ${shop.name} (${[shop.marketName, shop.state].filter(Boolean).join(', ')}) with 100% Escrow Protection!`,
          url: shareUrl,
        });
        return;
      }
    } catch {
      // Fallback to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Shop link copied to clipboard!');
    } catch {
      showToast('Share link ready!');
    }
  };

  const getRowQty = (prodId: string | number, maxStock: number) => {
    const current = rowQuantities[String(prodId)] ?? 1;
    if (maxStock <= 0) return 0;
    return Math.min(Math.max(1, current), maxStock);
  };

  const adjustRowQty = (prodId: string | number, delta: number, maxStock: number) => {
    setRowQuantities((prev) => {
      const curr = prev[String(prodId)] ?? 1;
      const next = Math.min(Math.max(1, curr + delta), Math.max(1, maxStock));
      return { ...prev, [String(prodId)]: next };
    });
  };

  const isOwnerViewing = Boolean(
    (shop.ownerId &&
      ((user?.id && String(user.id) === String(shop.ownerId)) ||
        (currentUser?.id && String(currentUser.id) === String(shop.ownerId)))) ||
      (shop.phone &&
        (isSamePhone(user?.phoneNumber, shop.phone) || isSamePhone(currentUser?.phone, shop.phone)))
  );

  const handleAddToCart = (prod: MarketProduct, qty: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isOwnerViewing) {
      showToast(SELF_PURCHASE_TOAST_MESSAGE);
      return;
    }
    const isUnlim =
      Boolean(prod.unlimitedStock) ||
      Boolean(prod.isService) ||
      isServiceCategory(prod.category);
    const availStock = Math.max(0, Math.round(Number(prod.stock ?? 0)));
    const reservedStock = Math.max(0, Math.round(Number(prod.reservedStock ?? 0)));
    if (!isUnlim && availStock <= 0) {
      showToast(buildOversellErrorMessage(prod.name, 0, reservedStock));
      return;
    }
    const existingCart = getMarketCart(buyerCartId);
    const alreadyInCartQty = existingCart
      .filter((c) => String(c.productId) === String(prod.id))
      .reduce((s, c) => s + (Number(c.quantity) || 0), 0);
    const totalRequested = alreadyInCartQty + Math.max(1, Math.round(qty));
    if (!isUnlim && totalRequested > availStock) {
      showToast(buildOversellErrorMessage(prod.name, availStock, reservedStock, totalRequested));
      return;
    }
    const shopCat = prod.category || target?.businessType || shop.description || 'General Merchandise';
    const merchantType =
      sanitizeProductTypeForCategory(prod.productType, shopCat) ||
      getDefaultProductTypeForCategory(shopCat);
    const merchantBagWeight =
      merchantType === 'Bag' ? prod.bagWeight || '50kg' : undefined;
    addToMarketCart(
      {
        ...prod,
        category: shopCat,
        locationState: prod.locationState || shop.state,
        sellingLocation: prod.sellingLocation || shop.sellingLocation || shop.state,
        productType: merchantType,
        bagWeight: merchantBagWeight,
      },
      qty,
      undefined,
      buyerCartId
    );
    syncCartCount();
    showToast(`Added ${qty}x "${prod.name.slice(0, 22)}" to cart`);
  };

  const handleBuyNowEscrow = (prod: MarketProduct, qty: number) => {
    const isGuest =
      !isUserAuthenticated(user) &&
      !(currentUser?.phone || currentUser?.email || (currentUser?.id && String(currentUser.id) !== 'guest'));
    if (isGuest) {
      savePostLoginRedirect(
        'market',
        'Sign in or Register to buy products and pay securely with Naznet Escrow.'
      );
      navigateTo('auth');
      return;
    }
    if (isOwnerViewing) {
      showToast(SELF_PURCHASE_TOAST_MESSAGE);
      return;
    }
    const isUnlim =
      Boolean(prod.unlimitedStock) ||
      Boolean(prod.isService) ||
      isServiceCategory(prod.category);
    const availStock = Math.max(0, Math.round(Number(prod.stock ?? 0)));
    const reservedStock = Math.max(0, Math.round(Number(prod.reservedStock ?? 0)));
    if (!isUnlim && availStock <= 0) {
      showToast(buildOversellErrorMessage(prod.name, 0, reservedStock));
      return;
    }
    const existingCart = getMarketCart(buyerCartId);
    const alreadyInCartQty = existingCart
      .filter((c) => String(c.productId) === String(prod.id))
      .reduce((s, c) => s + (Number(c.quantity) || 0), 0);
    const totalRequested = alreadyInCartQty + Math.max(1, Math.round(qty));
    if (!isUnlim && totalRequested > availStock) {
      showToast(buildOversellErrorMessage(prod.name, availStock, reservedStock, totalRequested));
      return;
    }
    const shopCat = prod.category || target?.businessType || shop.description || 'General Merchandise';
    const merchantType =
      sanitizeProductTypeForCategory(prod.productType, shopCat) ||
      getDefaultProductTypeForCategory(shopCat);
    const merchantBagWeight =
      merchantType === 'Bag' ? prod.bagWeight || '50kg' : undefined;
    addToMarketCart(
      {
        ...prod,
        category: shopCat,
        locationState: prod.locationState || shop.state,
        sellingLocation: prod.sellingLocation || shop.sellingLocation || shop.state,
        productType: merchantType,
        bagWeight: merchantBagWeight,
      },
      qty,
      undefined,
      buyerCartId
    );
    syncCartCount();
    setSelectedProduct(null);
    setMarketInitialView('cart', 'address');
    navigateTo('market');
  };

  const handleGoToCart = () => {
    setMarketInitialView('cart', 'cart');
    navigateTo('market');
  };

  const handleBookService = (prod: MarketProduct, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isOwnerViewing) {
      showToast(SELF_PURCHASE_TOAST_MESSAGE);
      return;
    }
    setSelectedProduct(null);
    setChatSentNote(null);
    setChatInput(
      `Hello ${shop.name}, I want to book your service: ${prod.name} (₦${prod.finalPrice.toLocaleString()}). When are you available?`
    );
    setIsChatOpen(true);
  };

  const handleSendChatInquiry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setChatSentNote(
      `Booking / Inquiry noted for ${shop.name}. For instant reply, tap Call or WhatsApp above!`
    );
    setChatInput('');
  };

  const joinedLabel = useMemo(() => {
    if (!shop.createdAt) return 'Verified Member';
    const d = new Date(shop.createdAt);
    if (isNaN(d.getTime())) return 'Verified Member';
    return `Joined ${d.toLocaleDateString('en-NG', { month: 'short', year: 'numeric' })}`;
  }, [shop.createdAt]);

  const headerLocation = [shop.marketName, shop.state].filter(Boolean).join(', ');
  const waPhone = formatNigeriaWhatsApp(shop.phone);

  // Buyer trying to visit a closed/locked shop directly (e.g. /store/danhalima):
  // Show dedicated "This Shop is Currently Closed" page — NEVER show products or Add to Cart.
  if (!isLoading && !shop.isOpen && !isOwnerViewing) {
    return (
      <div className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white font-sans relative">
        <PhoneStatusBar dark={true} />

        <header className="px-[10px] py-[8px] bg-[#130826] border-b border-purple-900/60 sticky top-0 z-30 shadow-md">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigateTo('market')}
              className="w-7 h-7 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition cursor-pointer shrink-0"
              aria-label="Back to Market"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="text-[13px] font-black text-white truncate">{shop.name}</h1>
              <p className="text-[10px] text-rose-300 font-bold">Currently Closed</p>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-5">
          <div className="max-w-sm w-full bg-[#241342] border border-rose-500/40 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300">
              <Lock className="w-8 h-8" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-400/40 text-[10px] font-black uppercase tracking-wider">
                CLOSED
              </span>
              <h2 className="text-lg font-black text-white leading-tight">
                This Shop is Currently Closed
              </h2>
              <p className="text-sm font-black text-amber-300 uppercase tracking-wide">
                {shop.name}
              </p>
              <p className="text-xs text-purple-200 leading-relaxed pt-1">
                Shop is closed, please check back later
              </p>
              {shop.closedReason && (
                <p className="text-[11px] font-bold text-rose-200 bg-rose-950/50 border border-rose-500/30 rounded-xl px-3 py-1.5 inline-block mt-1">
                  Note: {shop.closedReason}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigateTo('market')}
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 hover:from-[#e65c00] hover:to-amber-600 text-white font-black text-xs shadow-lg transition cursor-pointer flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Market</span>
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white font-sans relative">
      <PhoneStatusBar dark={true} />

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white px-4 py-2 rounded-2xl shadow-xl text-xs font-black flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* ================= TOP HEADER ================= */}
      <header className="px-[10px] py-[8px] bg-[#130826] border-b border-purple-900/60 sticky top-0 z-30 shadow-md space-y-[6px]">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleBack}
            className="w-7 h-7 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition cursor-pointer shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <CategoryIcon className={`w-3.5 h-3.5 shrink-0 ${categoryTheme.accentTextClass}`} />
              <h1 className="text-[13px] font-black text-white leading-[1.15] line-clamp-2">
                {shop.name}
                {headerLocation ? ` - ${headerLocation}` : ''}
              </h1>
              {shop.isVerified && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[8.5px] font-black shrink-0">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  <span>Verified</span>
                </span>
              )}
            </div>
            <p className="text-[10px] text-purple-300 leading-[1.1] truncate mt-[2px]">
              {shop.description || `Verified Naznet ${categoryTheme.shortNoun}`} • 100% Escrow Protected
            </p>
            {(() => {
              const shopSellingBadge = formatSellingLocationBadge(shop.sellingLocation);
              if (!shopSellingBadge) return null;
              const isNationwide = isNationwideSellingLocation(shop.sellingLocation);
              return (
                <div className="mt-1 flex items-center">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black border max-w-full ${
                      isNationwide
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                        : 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                    }`}
                  >
                    {isNationwide ? (
                      <Globe className="w-2.5 h-2.5 shrink-0 text-emerald-300" />
                    ) : (
                      <MapPin className="w-2.5 h-2.5 shrink-0 text-sky-300" />
                    )}
                    <span className="truncate">{shopSellingBadge}</span>
                  </span>
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isOwnerViewing && (
              <button
                type="button"
                onClick={() => navigateTo('merchant_dashboard')}
                className="h-7 px-2 rounded-[8px] bg-purple-800/80 hover:bg-purple-700 border border-purple-500/50 flex items-center gap-1 text-[9.5px] font-black text-white cursor-pointer"
                title={`Open ${categoryTheme.dashboardHeaderLabel}`}
              >
                <LayoutDashboard className="w-3 h-3 text-amber-300" />
                <span>Manage</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleShareShop}
              className="w-7 h-7 rounded-[8px] bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:text-white cursor-pointer"
              title={`Share ${categoryTheme.shortNoun}`}
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
            {shop.phone && (
              <a
                href={`tel:${shop.phone}`}
                className="w-7 h-7 rounded-[8px] bg-emerald-600/25 border border-emerald-500/40 flex items-center justify-center text-emerald-300 hover:bg-emerald-600 hover:text-white cursor-pointer"
                title={`Call ${shop.phone}`}
              >
                <Phone className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </header>

      {/* ================= SCROLLABLE BODY ================= */}
      <main className="flex-1 overflow-y-auto pb-[72px]">
        <div className="px-[8px] pt-[8px] space-y-[8px]">
          {isOwnerViewing && !shop.isOpen && (
            <div className="p-2.5 rounded-[12px] bg-rose-500/15 border border-rose-500/40 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-4 h-4 text-rose-300 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-black text-rose-200 leading-tight">
                    Your Shop is Currently CLOSED (Hidden from Buyers)
                  </p>
                  <p className="text-[9.5px] text-rose-200/80 leading-tight">
                    Only you can preview this page. Open your shop from My Shop to appear in Market again.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('merchant_dashboard')}
                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black shrink-0 cursor-pointer"
              >
                Open in My Shop
              </button>
            </div>
          )}
          {/* ================= 3 PHOTOS SIDE BY SIDE (MAIN FEATURE: [CAC + RC] [OWNER/DIRECTOR/MANAGER] [LOGO]) ================= */}
          <div
            className={`${categoryTheme.topContainerGradient} border ${categoryTheme.topContainerBorder} rounded-[14px] p-[9px] shadow-lg`}
          >
            {/* Shop Identity Banner Row inside Top Container */}
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-white/20">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <div className="w-6 h-6 rounded-lg bg-white/20 backdrop-blur-xs flex items-center justify-center text-white shrink-0">
                  <CategoryIcon className="w-3.5 h-3.5" />
                </div>
                <span
                  className="text-[12px] font-black text-white uppercase tracking-wider leading-tight line-clamp-2"
                  title={shop.name}
                >
                  {(shop.name || categoryTheme.shortNoun).toUpperCase()}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/30 border border-white/25 text-white text-[9.5px] font-black shrink-0">
                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-300" />
                <span>{shop.isVerified ? categoryTheme.verifiedBadgeText : 'Pending'}</span>
              </span>
            </div>

            <div className="flex items-end justify-center gap-2.5 sm:gap-4">
              {/* BOX 1: CAC CERTIFICATE (LEFT - SMALL 90x120 ROUNDED 12px + 2px GREEN BORDER, TAP TO ZOOM FULL-SCREEN) */}
              <div className="flex flex-col items-center shrink-0">
                {shop.cacCertificateUrl ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCacZoom(1);
                      setPhotoViewer({
                        title: `${shop.name} — CAC Certificate${rcDisplayText ? ` (${rcDisplayText})` : ''}`,
                        url: shop.cacCertificateUrl,
                        type: 'cac',
                        cacVerified: shop.cacVerified,
                      });
                    }}
                    className="w-[86px] min-[375px]:w-[90px] h-[120px] rounded-[12px] overflow-hidden bg-slate-800/90 border-2 border-emerald-400 flex flex-col items-center justify-center relative cursor-pointer group shrink-0 shadow-md"
                  >
                    <img
                      src={getThumbnailImageUrl(shop.cacCertificateUrl, { width: 300, quality: 60 })}
                      alt="CAC Certificate"
                      loading="lazy"
                      decoding="async"
                      onError={(e) => handleOptimizedImageError(e.currentTarget, shop.cacCertificateUrl)}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                    <span
                      className={`absolute bottom-1 left-1 right-1 px-1 py-0.5 rounded text-[6.5px] font-black flex items-center justify-center gap-0.5 leading-none truncate shadow-xs ${
                        shop.cacVerified
                          ? 'bg-emerald-600 text-white'
                          : 'bg-amber-400 text-slate-950'
                      }`}
                    >
                      {shop.cacVerified ? (
                        <>
                          <CheckCircle2 className="w-2 h-2 shrink-0" />
                          <span className="truncate">CAC Verified</span>
                        </>
                      ) : (
                        <span className="truncate">Pending</span>
                      )}
                    </span>
                  </button>
                ) : isOwnerViewing && shop.shopId ? (
                  <label className="w-[86px] min-[375px]:w-[90px] h-[120px] rounded-[12px] overflow-hidden bg-slate-900/85 border-2 border-dashed border-emerald-400/90 flex flex-col items-center justify-center relative cursor-pointer p-1.5 text-center space-y-1 shrink-0 shadow-md">
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (ev) => {
                        const file = ev.target.files?.[0];
                        ev.target.value = '';
                        if (!file || !shop.shopId) return;
                        setUploadingCacInline(true);
                        const up = await uploadShopDocumentToSupabase(shop.shopId, 'cac', file, {
                          shopId: shop.shopId,
                        });
                        if (up.success && up.publicUrl) {
                          await saveShopDocumentUrlToSupabase(shop.shopId, 'cac', up.publicUrl);
                          setShop((prev) => ({
                            ...prev,
                            cacCertificateUrl: up.publicUrl || null,
                            cacVerified: false,
                          }));
                          showToast('CAC Uploaded - Pending Verification ✓');
                        } else {
                          showToast(up.error || 'Could not upload CAC.');
                        }
                        setUploadingCacInline(false);
                      }}
                    />
                    <Upload className="w-3.5 h-3.5 text-amber-300" />
                    <span className="text-[8.5px] font-bold text-slate-200 leading-tight">
                      {uploadingCacInline ? 'Optimizing image...' : rcDisplayText ? 'Upload CAC' : 'No CAC'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[7.5px] font-black">
                      Upload CAC
                    </span>
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setCacZoom(1);
                      setPhotoViewer({
                        title: `${shop.name} — CAC Certificate${rcDisplayText ? ` (${rcDisplayText})` : ''}`,
                        url: null,
                        type: 'cac',
                        cacVerified: shop.cacVerified,
                      });
                    }}
                    className="w-[86px] min-[375px]:w-[90px] h-[120px] rounded-[12px] overflow-hidden bg-slate-900/85 border-2 border-emerald-400/80 flex flex-col items-center justify-center relative cursor-pointer p-1.5 text-center space-y-1 shrink-0 shadow-md"
                  >
                    <div className="w-7 h-7 rounded-full bg-slate-700/80 border border-slate-500 flex items-center justify-center text-slate-200">
                      <Lock className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[8.5px] font-bold text-slate-200 leading-tight">
                      {rcDisplayText ? 'CAC Registered' : 'No CAC'}
                    </span>
                    {rcDisplayText && (
                      <span className="px-1 py-0.5 rounded bg-emerald-600 text-white text-[6.5px] font-black leading-none flex items-center gap-0.5">
                        <CheckCircle2 className="w-2 h-2" />
                        <span>CAC Verified</span>
                      </span>
                    )}
                  </button>
                )}

                {/* ALWAYS show RC Number in BOLD under CAC Certificate when present */}
                {rcDisplayText && (
                  <span className="mt-1 px-1.5 py-0.5 rounded bg-black/45 border border-white/25 text-[9.5px] font-black text-white font-mono leading-none text-center">
                    {rcDisplayText}
                  </span>
                )}
                <span className="text-[11px] font-bold text-white mt-1 text-center leading-tight drop-shadow-xs">
                  {rcDisplayText
                    ? `CAC Certificate`
                    : 'CAC Certificate'}
                </span>
              </div>

              {/* BOX 2: OWNER / DIRECTOR / MANAGER (MIDDLE - MEDIUM 115x145 ROUNDED 12px + 3px BORDER) */}
              <div className="flex flex-col items-center shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setPhotoViewer({
                      title: `${shop.ownerName} — ${categoryTheme.ownerLabel}`,
                      url: shop.ownerPhotoUrl,
                      type: 'owner',
                    })
                  }
                  className={`w-[115px] h-[145px] rounded-[12px] overflow-hidden bg-gradient-to-br from-slate-800 to-slate-950 border-[3px] ${categoryTheme.ownerBorderClass} flex items-center justify-center relative cursor-pointer shadow-lg group shrink-0`}
                >
                  <span
                    className={`absolute top-1.5 left-1/2 -translate-x-1/2 z-10 px-[8px] py-[3px] rounded-full ${categoryTheme.ownerBadgeBgClass} text-white text-[11px] font-black uppercase tracking-wider leading-none shadow-md whitespace-nowrap border border-white/25`}
                  >
                    {categoryTheme.ownerBadge}
                  </span>
                  {shop.ownerPhotoUrl ? (
                    <img
                      src={getThumbnailImageUrl(shop.ownerPhotoUrl, { width: 300, quality: 60 })}
                      alt={shop.ownerName}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => handleOptimizedImageError(e.currentTarget, shop.ownerPhotoUrl)}
                      className="w-full h-full object-cover group-hover:scale-105 transition"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center p-2 text-center mt-3">
                      <div className="w-12 h-12 rounded-full bg-white/15 border border-white/40 flex items-center justify-center text-white">
                        <User className="w-7 h-7" />
                      </div>
                      <span className="text-[9.5px] text-white/90 font-semibold leading-tight line-clamp-2 mt-1">
                        {shop.ownerName}
                      </span>
                    </div>
                  )}
                </button>
                <span
                  className={`text-[13px] font-bold ${categoryTheme.ownerLabelTextClass} mt-1.5 text-center leading-none drop-shadow-xs`}
                >
                  {categoryTheme.ownerLabel}
                </span>
              </div>

              {/* BOX 3: BUSINESS LOGO (RIGHT - 84x84 PERFECT CIRCLE) */}
              <div className="flex flex-col items-center shrink-0">
                <div className="h-[145px] flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      shop.logoUrl &&
                      setPhotoViewer({
                        title: `${shop.name} — ${categoryTheme.logoLabel}`,
                        url: shop.logoUrl,
                        type: 'logo',
                      })
                    }
                    className={`w-[84px] h-[84px] rounded-full overflow-hidden bg-gradient-to-br from-slate-900/80 to-black/70 border-[3px] ${categoryTheme.logoBorderClass} shadow-lg flex items-center justify-center relative cursor-pointer group shrink-0`}
                  >
                    {shop.logoUrl ? (
                      <img
                        src={getThumbnailImageUrl(shop.logoUrl, { width: 300, quality: 60 })}
                        alt={`${shop.name} Logo`}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => handleOptimizedImageError(e.currentTarget, shop.logoUrl)}
                        className="w-full h-full object-cover group-hover:scale-105 transition"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-center">
                        <span className="text-lg font-black text-white tracking-tight leading-none">
                          {shop.name.slice(0, 2).toUpperCase()}
                        </span>
                        <CategoryIcon className="w-3.5 h-3.5 text-white/85 mt-1" />
                      </div>
                    )}
                  </button>
                </div>
                <span
                  className={`text-[10.5px] font-bold ${categoryTheme.logoLabelTextClass} mt-1.5 text-center leading-none drop-shadow-xs`}
                >
                  {categoryTheme.logoLabel}
                </span>
              </div>
            </div>
          </div>

          {/* ================= COMPACT SHOP INFO ROW ================= */}
          <div className="bg-[#23143f]/90 border border-purple-800/60 rounded-[12px] p-[8px] space-y-1.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <UserCheck className="w-3.5 h-3.5 text-[#ff6b00] shrink-0" />
                <span className="font-bold text-white truncate">{shop.ownerName}</span>
                {shop.phone && (
                  <span className="text-[10px] font-mono text-purple-300 shrink-0">
                    • {shop.phone}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {shop.phone && (
                  <a
                    href={`tel:${shop.phone}`}
                    className="px-2 py-1 rounded-[8px] bg-purple-900/70 hover:bg-purple-800 border border-purple-600/50 text-white font-bold text-[10px] inline-flex items-center gap-1"
                  >
                    <Phone className="w-2.5 h-2.5 text-emerald-400" />
                    <span>Call</span>
                  </a>
                )}
                {waPhone && (
                  <a
                    href={`https://wa.me/${waPhone}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-1 rounded-[8px] bg-emerald-600/25 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white font-bold text-[10px] inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-2.5 h-2.5" />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-purple-200 pt-1 border-t border-purple-800/40">
              <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold">
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                <span>{shop.rating.toFixed(1)}</span>
              </span>

              <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                <Package className="w-3 h-3" />
                <span>{products.length} {products.length === 1 ? 'Product' : 'Products'}</span>
              </span>

              <span className="inline-flex items-center gap-1 text-purple-300">
                <Calendar className="w-3 h-3 text-purple-400" />
                <span>{joinedLabel}</span>
              </span>

              {(shop.stallNumber || shop.marketName) && (
                <span className="inline-flex items-center gap-1 text-amber-200 font-semibold">
                  <MapPin className="w-3 h-3 text-[#ff6b00] shrink-0" />
                  <span className="truncate max-w-[200px]">
                    {shop.stallNumber || `${shop.marketName}, ${shop.state}`}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* ================= CREATE INVOICE CTA BUTTON ================= */}
          <button
            type="button"
            onClick={() => setIsInvoiceModalOpen(true)}
            className="w-full py-2.5 px-4 rounded-[12px] bg-gradient-to-r from-[#AF2EBF] via-purple-600 to-indigo-600 hover:brightness-110 text-white font-black text-xs shadow-lg shadow-purple-950/40 flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition border border-purple-400/30"
          >
            <span>🧾 {isOwnerViewing ? 'Create Invoice for Customer' : 'Create Invoice'}</span>
          </button>
        </div>

        {/* ================= STICKY SEARCH & CATEGORY FILTER INSIDE SHOP ================= */}
        <div className="sticky top-0 z-20 bg-[#1a0f2e]/95 backdrop-blur-xs px-[8px] py-[6px] border-b border-purple-900/40 space-y-[6px] mt-1">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={categoryTheme.searchPlaceholder}
              className="w-full h-[36px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-7 text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-purple-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {shopCategories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
              {shopCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap cursor-pointer transition ${
                    selectedCategory === cat
                      ? 'bg-[#ff6b00] text-white'
                      : 'bg-[#23143f] text-purple-200 border border-purple-800/60 hover:border-purple-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ================= PRODUCT LIST (COMPACT VERTICAL ROWS) ================= */}
        <div className="px-[8px] pt-[6px] space-y-[5px]">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-[11px] font-black uppercase tracking-wider text-purple-200">
              {filteredProducts.length} {filteredProducts.length === 1 ? 'Product' : 'Products'} {categoryTheme.productsHeadingSuffix}
            </h2>
            <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              <span>Escrow Protected</span>
            </span>
          </div>

          {isLoading ? (
            <div className="p-6 rounded-[12px] bg-[#23143f] border border-purple-800/50 text-center text-xs text-purple-300">
              Loading {categoryTheme.shortNoun.toLowerCase()} products...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="p-7 rounded-[12px] bg-[#23143f] border border-purple-800/50 text-center space-y-2">
              <Package className="w-8 h-8 text-purple-400 mx-auto" />
              <p className="text-xs font-bold text-white">{categoryTheme.emptyProductsText}</p>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                  }}
                  className="px-3 py-1 rounded-lg bg-[#ff6b00] text-white text-[11px] font-bold cursor-pointer"
                >
                  Reset Search
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col">
              {filteredProducts.map((prod) => {
                const isService = Boolean(prod.isService) || isServiceCategory(prod.category);
                const isUnlimited = Boolean(prod.unlimitedStock) || isService;
                const effectiveStock = isUnlimited ? 999 : prod.stock;
                const isOut = !isUnlimited && effectiveStock <= 0;
                const qty = getRowQty(prod.id, effectiveStock);
                const placeholderImg = getCategoryPlaceholderImage(prod.category);

                const originalImgUrl = prod.images[0] || placeholderImg;
                const thumbImgUrl = getThumbnailImageUrl(originalImgUrl, {
                  width: 300,
                  quality: 60,
                });

                return (
                  <div
                    key={prod.id}
                    onClick={() => handleOpenProductDetail(prod, qty)}
                    className="w-full min-h-[84px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] p-[8px] mb-[5px] last:mb-0 flex items-center gap-[8px] cursor-pointer transition"
                  >
                    {/* LEFT: 60x60 PRODUCT PHOTO (400px thumbnail + lazy loading) */}
                    <div className="relative w-[62px] h-[62px] shrink-0">
                      <img
                        src={thumbImgUrl || placeholderImg}
                        alt={prod.name}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full rounded-[8px] object-cover bg-purple-950 border border-purple-700/40"
                        onError={(e) => {
                          handleOptimizedImageError(e.currentTarget, originalImgUrl, placeholderImg);
                        }}
                      />
                      {prod.discount > 0 && (
                        <span className="absolute -top-1 -left-1 px-1 py-0.2 rounded bg-[#ff6b00] text-white text-[8px] font-black shadow-xs">
                          -{prod.discount}%
                        </span>
                      )}
                      {prod.images.length > 1 && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-white text-[8px] font-bold">
                          1/{prod.images.length}
                        </span>
                      )}
                    </div>

                    {/* MIDDLE: NAME, BADGES, DESCRIPTION, PRICE */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1 flex-wrap mb-[2px]">
                        {prod.condition && !isService && (
                          <span className="px-1.5 py-0.2 rounded bg-purple-900/90 text-purple-200 border border-purple-700/50 text-[8px] font-bold">
                            {prod.condition}
                          </span>
                        )}
                        {prod.negotiable && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[8px] font-bold">
                            Negotiable
                          </span>
                        )}
                        {prod.brand && (
                          <span className="text-[8px] font-bold text-purple-300 truncate max-w-[70px]">
                            • {prod.brand}
                          </span>
                        )}
                      </div>
                      <h3 className="text-[13px] font-bold text-white leading-[1.15] truncate">
                        {prod.name}
                      </h3>
                      {(() => {
                        const prodBadge = formatSellingLocationBadge(
                          prod.sellingLocation || shop.sellingLocation
                        );
                        if (!prodBadge) return null;
                        const isNw = isNationwideSellingLocation(
                          prod.sellingLocation || shop.sellingLocation
                        );
                        return (
                          <div className="mt-[2px]">
                            <span
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[8.5px] font-bold border max-w-full ${
                                isNw
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                  : 'bg-sky-500/15 text-sky-200 border-sky-400/35'
                              }`}
                            >
                              {isNw ? (
                                <Globe className="w-2.5 h-2.5 shrink-0 text-emerald-400" />
                              ) : (
                                <MapPin className="w-2.5 h-2.5 shrink-0 text-sky-300" />
                              )}
                              <span className="truncate">{prodBadge}</span>
                            </span>
                          </div>
                        );
                      })()}
                      <p className="text-[11px] text-slate-300 leading-[1.15] line-clamp-2 mt-[2px]">
                        {prod.description}
                      </p>
                      <div className="flex items-baseline gap-1.5 mt-[3px]">
                        <span className="text-[14px] font-black text-[#ff6b00] leading-none">
                          ₦{prod.finalPrice.toLocaleString()}
                        </span>
                        {prod.price > prod.finalPrice && (
                          <span className="text-[10px] text-purple-400 line-through leading-none">
                            ₦{prod.price.toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* RIGHT: STOCK / SERVICE BOOKING, QTY SELECTOR, ADD TO CART (28px) */}
                    <div
                      className="shrink-0 flex flex-col items-end justify-between gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isOwnerViewing ? (
                        <>
                          <span className="text-[9.5px] text-purple-300 font-semibold leading-none">
                            {isService
                              ? 'Service'
                              : isOut
                              ? 'Out of Stock'
                              : isUnlimited
                              ? 'In Stock'
                              : `Qty: ${prod.stock}`}
                          </span>
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              showToast(SELF_PURCHASE_TOAST_MESSAGE);
                            }}
                            className="mt-1"
                          >
                            <button
                              type="button"
                              disabled
                              className="h-[28px] px-2.5 rounded-[8px] text-[10px] font-bold flex items-center gap-1 bg-slate-600/80 text-slate-300 border border-slate-500/50 cursor-not-allowed pointer-events-none"
                            >
                              <CategoryIcon className="w-3 h-3 shrink-0" />
                              <span>{categoryTheme.selfBlockLabel}</span>
                            </button>
                          </div>
                        </>
                      ) : isService ? (
                        <>
                          <span className="text-[9px] text-cyan-300 font-bold leading-none bg-cyan-500/15 px-1.5 py-0.5 rounded">
                            Service
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleBookService(prod, e)}
                            className="h-[28px] px-2.5 rounded-[8px] text-[10px] font-bold flex items-center gap-1 bg-gradient-to-r from-[#AF2EBF] to-purple-600 hover:brightness-110 text-white cursor-pointer active:scale-95 shadow-xs mt-1"
                          >
                            <Calendar className="w-3 h-3" />
                            <span>Book Service</span>
                          </button>
                        </>
                      ) : (
                        <>
                          {isOut ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[9px] font-black">
                              Out of Stock
                            </span>
                          ) : (
                            <span
                              className={`text-[10px] font-bold leading-none ${
                                !isUnlimited && prod.stock <= 10
                                  ? 'text-amber-400'
                                  : 'text-emerald-300'
                              }`}
                            >
                              {isUnlimited
                                ? 'In Stock (Unlimited)'
                                : prod.stock <= 10
                                ? `Low Stock: ${prod.stock}`
                                : `Qty: ${prod.stock} in stock`}
                            </span>
                          )}

                          {!isOut && (
                            <div className="flex items-center gap-1 bg-[#160b2b] border border-purple-800/60 rounded-[6px] px-1 py-0.5">
                              <button
                                type="button"
                                onClick={() => adjustRowQty(prod.id, -1, effectiveStock)}
                                className="w-4 h-4 rounded bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="w-2.5 h-2.5" />
                              </button>
                              <span className="text-[10px] font-black text-white px-1 min-w-[14px] text-center">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustRowQty(prod.id, 1, effectiveStock)}
                                className="w-4 h-4 rounded bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                                aria-label="Increase quantity"
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={isOut}
                            onClick={(e) => handleAddToCart(prod, qty, e)}
                            className={`h-[28px] px-2.5 rounded-[8px] text-[10px] font-bold flex items-center gap-1 transition ${
                              isOut
                                ? 'bg-rose-950/70 border border-rose-700/60 text-rose-300 cursor-not-allowed'
                                : 'bg-[#ff6b00] hover:brightness-110 text-white cursor-pointer active:scale-95 shadow-xs'
                            }`}
                          >
                            {isOut ? (
                              <span>Out of Stock</span>
                            ) : (
                              <>
                                <ShoppingCart className="w-3 h-3" />
                                <span>Add to Cart</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {hasMoreProducts && (
                <button
                  type="button"
                  disabled={isLoadingMoreProducts}
                  onClick={() => fetchShopProductsPage(shop, productsOffset, true, searchQuery)}
                  className="mt-2 w-full py-2.5 rounded-[10px] bg-purple-900/60 hover:bg-purple-800/80 border border-purple-600/50 text-purple-100 text-xs font-black transition cursor-pointer disabled:opacity-50"
                >
                  {isLoadingMoreProducts ? 'Loading more products...' : 'Load More Products'}
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      {/* ================= STICKY BOTTOM ACTION BAR ================= */}
      <footer className="sticky bottom-0 z-30 bg-[#130826] border-t border-purple-900/60 px-[8px] py-[6px] shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setChatSentNote(null);
                setIsChatOpen(true);
              }}
              className="h-[34px] px-2.5 rounded-[10px] bg-purple-900/70 hover:bg-purple-800 border border-purple-700/60 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-amber-300" />
              <span>Chat Seller</span>
            </button>

            {shop.phone && (
              <a
                href={`tel:${shop.phone}`}
                className="h-[34px] px-2.5 rounded-[10px] bg-emerald-600/25 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call Seller</span>
              </a>
            )}
          </div>

          <div className="flex flex-col items-end">
            <button
              type="button"
              onClick={handleGoToCart}
              className="h-[34px] px-3.5 rounded-[10px] bg-gradient-to-r from-[#ff6b00] to-amber-500 hover:brightness-110 text-white text-[11px] font-black inline-flex items-center gap-1.5 shadow-md cursor-pointer active:scale-95"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>View Cart ({cartCount})</span>
            </button>
            <span className="text-[8.5px] text-emerald-300 font-semibold mt-[2px]">
              Protected by Naznet Escrow
            </span>
          </div>
        </div>
      </footer>

      {/* ================= FULL-SCREEN PHOTO / ZOOMABLE CAC MODAL ================= */}
      {photoViewer && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xs flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#170a2a] border border-purple-700/60 rounded-2xl overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-black text-white truncate">{photoViewer.title}</span>
                {photoViewer.type === 'cac' && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-black shrink-0 ${
                      photoViewer.cacVerified
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-400 text-slate-950'
                    }`}
                  >
                    {photoViewer.cacVerified ? 'Admin CAC Verified' : 'Pending Verification'}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPhotoViewer(null)}
                className="w-7 h-7 rounded-full bg-purple-900/60 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-black/60 flex flex-col items-center justify-center min-h-[260px] max-h-[65vh] overflow-auto">
              {photoViewer.url ? (
                <img
                  src={getDetailImageUrl(photoViewer.url)}
                  alt={photoViewer.title}
                  decoding="async"
                  onError={(e) => handleOptimizedImageError(e.currentTarget, photoViewer.url)}
                  style={{
                    transform: `scale(${photoViewer.type === 'cac' || photoViewer.type === 'product' ? cacZoom : 1})`,
                    transformOrigin: 'center center',
                  }}
                  className="max-w-full max-h-[55vh] rounded-xl object-contain transition-transform duration-200"
                />
              ) : (
                <div className="text-center space-y-2 py-8">
                  {photoViewer.type === 'cac' ? (
                    <>
                      <Lock className="w-10 h-10 text-amber-400 mx-auto" />
                      <p className="text-sm font-bold text-white">CAC Not Uploaded Yet</p>
                      <p className="text-xs text-purple-300 max-w-xs">
                        This vendor has not uploaded their CAC certificate image yet. Naznet Admin verifies certificates as soon as uploaded.
                      </p>
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-10 h-10 text-[#ff6b00] mx-auto" />
                      <p className="text-sm font-bold text-white">{shop.ownerName}</p>
                      <p className="text-xs text-purple-300">
                        Owner photo has not been uploaded yet.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {(photoViewer.type === 'cac' || photoViewer.type === 'product') && photoViewer.url && (
              <div className="px-4 py-2.5 bg-[#110620] border-t border-purple-800/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-purple-300 font-semibold">
                    Zoom: {cacZoom.toFixed(1)}x
                  </span>
                  {photoViewer.galleryUrls && photoViewer.galleryUrls.length > 1 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          const urls = photoViewer.galleryUrls!;
                          const prevIdx =
                            ((photoViewer.galleryIndex ?? 0) - 1 + urls.length) % urls.length;
                          setPhotoViewer({
                            ...photoViewer,
                            galleryIndex: prevIdx,
                            url: urls[prevIdx],
                          });
                        }}
                        className="w-6 h-6 rounded bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[10px] font-bold text-white">
                        {(photoViewer.galleryIndex ?? 0) + 1}/{photoViewer.galleryUrls.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const urls = photoViewer.galleryUrls!;
                          const nextIdx = ((photoViewer.galleryIndex ?? 0) + 1) % urls.length;
                          setPhotoViewer({
                            ...photoViewer,
                            galleryIndex: nextIdx,
                            url: urls[nextIdx],
                          });
                        }}
                        className="w-6 h-6 rounded bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCacZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                    className="px-2.5 py-1 rounded-lg bg-purple-900/70 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                    <span>Out</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCacZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                    className="px-2.5 py-1 rounded-lg bg-[#ff6b00] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                    <span>Zoom In</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= PRODUCT DETAIL MODAL ================= */}
      {selectedProduct && (() => {
        const imgs =
          selectedProduct.images && selectedProduct.images.length > 0
            ? selectedProduct.images
            : [getCategoryPlaceholderImage(selectedProduct.category)];
        const safeIdx = Math.min(detailImageIdx, imgs.length - 1);
        const isService =
          Boolean(selectedProduct.isService) || isServiceCategory(selectedProduct.category);
        const isUnlimited = Boolean(selectedProduct.unlimitedStock) || isService;
        const maxQty = isUnlimited ? 999 : selectedProduct.stock;

        return (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-[#170a2a] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/60 flex items-center justify-between">
                <span className="text-xs font-black text-white truncate">{selectedProduct.name}</span>
                <button
                  type="button"
                  onClick={() => setSelectedProduct(null)}
                  className="w-7 h-7 rounded-full bg-purple-900/60 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 overflow-y-auto space-y-3">
                {/* Swipeable Photo Gallery (1/N counter, arrows, dots, thumbnails, tap to zoom) */}
                <div className="space-y-2">
                  <div
                    className="relative w-full h-52 rounded-2xl overflow-hidden bg-purple-950 border border-purple-800/60 select-none"
                    onTouchStart={(e) => {
                      touchStartXRef.current = e.touches[0].clientX;
                    }}
                    onTouchEnd={(e) => {
                      if (touchStartXRef.current === null || imgs.length <= 1) return;
                      const diff = e.changedTouches[0].clientX - touchStartXRef.current;
                      touchStartXRef.current = null;
                      if (Math.abs(diff) > 35) {
                        if (diff < 0) {
                          setDetailImageIdx((idx) => (idx + 1) % imgs.length);
                        } else {
                          setDetailImageIdx((idx) => (idx - 1 + imgs.length) % imgs.length);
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
                        setCacZoom(1);
                        setPhotoViewer({
                          title: selectedProduct.name,
                          url: imgs[safeIdx],
                          type: 'product',
                          galleryUrls: imgs,
                          galleryIndex: safeIdx,
                        });
                      }}
                      className="w-full h-full object-cover cursor-zoom-in"
                    />

                    {selectedProduct.discount > 0 && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#ff6b00] text-white text-[10px] font-black shadow-xs">
                        -{selectedProduct.discount}% OFF
                      </span>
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
                            setDetailImageIdx((idx) => (idx - 1 + imgs.length) % imgs.length);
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
                            setDetailImageIdx((idx) => (idx + 1) % imgs.length);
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
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                        {imgs.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setDetailImageIdx(idx)}
                            className={`w-11 h-11 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition ${
                              safeIdx === idx ? 'border-[#ff6b00]' : 'border-transparent opacity-60'
                            }`}
                          >
                            <img
                              src={getThumbnailImageUrl(url, { width: 300, quality: 60 })}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              onError={(e) => handleOptimizedImageError(e.currentTarget, url)}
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
                              safeIdx === idx ? 'w-3 bg-[#ff6b00]' : 'w-1.5 bg-purple-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Title, Category & Price */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-amber-300 uppercase">
                      {selectedProduct.category}
                      {selectedProduct.subCategory ? ` › ${selectedProduct.subCategory}` : ''}
                    </span>
                    <h3 className="text-sm font-black text-white mt-0.5">{selectedProduct.name}</h3>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-base font-black text-[#ff6b00] block">
                      ₦{selectedProduct.finalPrice.toLocaleString()}
                    </span>
                    {selectedProduct.price > selectedProduct.finalPrice && (
                      <span className="text-[10px] text-purple-400 line-through">
                        ₦{selectedProduct.price.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>

                {/* Smart Metadata Badges */}
                <div className="flex flex-wrap gap-1.5">
                  {(() => {
                    const detailBadge = formatSellingLocationBadge(
                      selectedProduct.sellingLocation || shop.sellingLocation
                    );
                    if (!detailBadge) return null;
                    const isNw = isNationwideSellingLocation(
                      selectedProduct.sellingLocation || shop.sellingLocation
                    );
                    return (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          isNw
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                            : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                        }`}
                      >
                        {isNw ? (
                          <Globe className="w-3 h-3 shrink-0 text-emerald-300" />
                        ) : (
                          <MapPin className="w-3 h-3 shrink-0 text-sky-300" />
                        )}
                        <span>{detailBadge}</span>
                      </span>
                    );
                  })()}
                  {selectedProduct.condition && !isService && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-900/70 border border-purple-700/60 text-purple-100 text-[10px] font-bold">
                      Condition: {selectedProduct.condition}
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

                <p className="text-xs text-purple-200 leading-relaxed">
                  {selectedProduct.description}
                </p>

                {/* Delivery, Warranty & Return Policy */}
                <div className="p-2.5 rounded-xl bg-[#120722] border border-purple-900/60 space-y-1 text-[11px] text-purple-200">
                  {selectedProduct.deliveryType && (
                    <div className="flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#ff6b00] shrink-0" />
                      <span>
                        Delivery: <strong className="text-white">{selectedProduct.deliveryType}</strong>
                        {selectedProduct.deliveryFee && selectedProduct.deliveryFee > 0
                          ? ` (₦${selectedProduct.deliveryFee.toLocaleString()})`
                          : ''}
                      </span>
                    </div>
                  )}
                  {selectedProduct.warranty && (
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>
                        Warranty: <strong className="text-white">{selectedProduct.warranty}</strong>
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5 text-emerald-300">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      {selectedProduct.returnPolicy || '7 Days Return if not as described'}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-950/50 border border-emerald-500/30 flex items-center gap-2 text-[11px] text-emerald-200">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    100% Naznet Escrow Protected •{' '}
                    {isService
                      ? 'Service Booking & Escrow'
                      : isUnlimited
                      ? 'Unlimited Stock Available'
                      : selectedProduct.stock > 0
                      ? `${selectedProduct.stock} units available`
                      : 'Out of Stock'}
                  </span>
                </div>

                {!isOwnerViewing && !isService && maxQty > 0 && (
                  <div className="flex items-center justify-between p-2.5 bg-[#120722] rounded-xl border border-purple-900/60">
                    <span className="text-xs font-bold text-white">Select Quantity</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                        className="w-7 h-7 rounded-lg bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-sm font-black text-white">{detailQty}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!isUnlimited && detailQty >= maxQty) {
                            showToast(
                              buildOversellErrorMessage(
                                selectedProduct.name,
                                selectedProduct.stock,
                                Number(selectedProduct.reservedStock || 0),
                                detailQty + 1
                              )
                            );
                            return;
                          }
                          setDetailQty((q) => Math.min(maxQty, q + 1));
                        }}
                        className="w-7 h-7 rounded-lg bg-purple-900/70 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3 bg-[#110620] border-t border-purple-800/60 flex items-center gap-2">
                {isOwnerViewing ? (
                  <div
                    onClick={() => showToast(SELF_PURCHASE_TOAST_MESSAGE)}
                    className="w-full"
                  >
                    <button
                      type="button"
                      disabled
                      className="w-full py-2.5 rounded-xl bg-slate-700/80 border border-slate-600 text-slate-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-not-allowed pointer-events-none"
                    >
                      <CategoryIcon className="w-3.5 h-3.5" />
                      <span>{categoryTheme.selfBlockLabel}</span>
                    </button>
                  </div>
                ) : isService ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleBookService(selectedProduct)}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-purple-600 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Book Service</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBuyNowEscrow(selectedProduct, 1)}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Book via Escrow</span>
                    </button>
                  </>
                ) : maxQty <= 0 ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 rounded-xl bg-rose-950/70 border border-rose-700/60 text-rose-300 font-black text-xs flex items-center justify-center gap-1.5 cursor-not-allowed"
                  >
                    <span>Out of Stock</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={maxQty <= 0}
                      onClick={() => {
                        handleAddToCart(selectedProduct, detailQty);
                        setSelectedProduct(null);
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-purple-950 border border-purple-700/60 text-purple-100 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>Add to Cart</span>
                    </button>
                    <button
                      type="button"
                      disabled={maxQty <= 0}
                      onClick={() => handleBuyNowEscrow(selectedProduct, detailQty)}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Buy Now via Escrow</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================= CHAT SELLER MODAL ================= */}
      {isChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#170a2a] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#110620] border-b border-purple-800/60 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-[#ff6b00]" />
                <h3 className="text-xs font-black text-white">Contact {shop.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsChatOpen(false)}
                className="w-7 h-7 rounded-full bg-purple-900/60 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-[#23143f] border border-purple-800/50 space-y-1">
                <p className="font-bold text-white">Owner: {shop.ownerName}</p>
                <p className="text-purple-200 text-[11px]">
                  {[shop.stallNumber, shop.marketName, shop.state].filter(Boolean).join(', ')}
                </p>
                {shop.phone && (
                  <p className="font-mono text-amber-300 font-bold text-[11px]">{shop.phone}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {waPhone && (
                  <a
                    href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Hello ${shop.name}, I found your shop on Naznet Market and would like to inquire about your products.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Chat on WhatsApp</span>
                  </a>
                )}
                {shop.phone && (
                  <a
                    href={`tel:${shop.phone}`}
                    className="flex-1 py-2.5 rounded-xl bg-purple-800 hover:bg-purple-700 text-white font-black text-xs flex items-center justify-center gap-1.5"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Direct</span>
                  </a>
                )}
              </div>

              <form onSubmit={handleSendChatInquiry} className="space-y-2 pt-1 border-t border-purple-800/50">
                <label className="block text-[10px] font-bold text-purple-300 uppercase">
                  Or leave an inquiry note
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Ask price, bulk discount, availability..."
                    className="flex-1 px-3 py-2 bg-[#120722] border border-purple-800 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 rounded-xl bg-[#ff6b00] text-white font-bold cursor-pointer flex items-center"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
                {chatSentNote && (
                  <p className="text-[11px] text-emerald-300 font-semibold">{chatSentNote}</p>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ================= CREATE INVOICE MODAL ================= */}
      <CreateInvoiceModal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
        shop={{
          shopId: shop.shopId,
          name: shop.name,
          ownerId: shop.ownerId,
          logoUrl: shop.logoUrl,
          phone: shop.phone,
          marketName: shop.marketName,
          state: shop.state,
          sellingLocation: shop.sellingLocation,
          stallNumber: shop.stallNumber,
          category: shop.description || target?.businessType || products[0]?.category || '',
          businessType: target?.businessType || shop.description || products[0]?.category || '',
        }}
        products={products}
        currentUserId={user?.id || currentUser?.id ? String(user?.id || currentUser?.id) : null}
        isOwnerViewing={isOwnerViewing}
        defaultBuyerName={user?.fullName || currentUser?.name || ''}
        defaultBuyerPhone={user?.phoneNumber || currentUser?.phone || ''}
        onNavigateFundWallet={() => navigateTo('fund_wallet')}
        onInvoiceCreated={(_inv, toastMsg) => {
          showToast(toastMsg);
        }}
      />
    </div>
  );
};
