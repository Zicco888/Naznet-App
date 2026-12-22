import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Plus,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Tag,
  MapPin,
  Truck,
  MessageCircle,
  ShieldCheck,
  AlertCircle,
  Sparkles,
  Infinity as InfinityIcon,
  RefreshCw,
  CheckCircle2,
  Copy,
  Check,
  History,
  Save,
  Lock,
  Package,
} from 'lucide-react';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import {
  uploadProductImageToSupabase,
  retryInlineProductImageToSupabase,
  fetchProductsTableColumns,
  extractMissingColumnName,
  saveProductMetaSupplement,
} from '../../lib/nigeriaDirectory';
import {
  StockHistoryEntry,
  fetchStockHistoryForProduct,
  recordStockHistoryEntry,
  invalidateAllProductCaches,
} from '../../lib/shopInventory';
import { NIGERIA_STATES_ALL } from '../../data/nigeriaDirectoryCatalog';
import { getThumbnailUrl } from '../../lib/imageOptimization';
import {
  POPULAR_NIGERIA_BRANDS,
  PRODUCT_SIZE_CHIPS,
  PRODUCT_COLOR_OPTIONS,
  WARRANTY_OPTIONS,
  isServiceCategory,
  getCategoryPlaceholderImage,
  normalizeMarketCategory,
} from '../../data/productCategories';
import { resolveMerchantRegistrationCategory } from '../../lib/businessCategories';

import {
  NATIONWIDE_SELLING_LOCATION,
  isNationwideSellingLocation,
  formatSellingLocationBadge,
  resolveNigeriaStateFromSellingLocation,
  resolveShopSellingLocation,
  saveSellingLocationSupplement,
} from '../../lib/sellingLocation';

import {
  ALL_PRODUCT_TYPES,
  getProductTypesForShopCategory,
  sanitizeProductTypeForCategory,
} from '../../lib/deliverySettings';

export const PRODUCT_TYPE_OPTIONS = ALL_PRODUCT_TYPES;

export const BAG_WEIGHT_PRESET_CHIPS = ['50kg', '25kg', '10kg', '5kg', '1kg'] as const;
export const BAG_WEIGHT_ALL_CHIPS = [...BAG_WEIGHT_PRESET_CHIPS, 'Other'] as const;

export const JERRYCAN_SIZE_PRESET_CHIPS = [
  '25 Litre',
  '20 Litre',
  '10 Litre',
  '5 Litre',
  '2 Litre',
] as const;
export const JERRYCAN_SIZE_ALL_CHIPS = [...JERRYCAN_SIZE_PRESET_CHIPS, 'Other'] as const;

export interface AddProductShopContext {
  id: string;
  name: string;
  owner_id: string;
  category?: string;
  business_type?: string;
  businessType?: string;
  business_category?: string;
  description?: string;
  state?: string;
  market_name?: string;
  market?: string;
  address?: string;
  status?: string;
  sellingLocation?: string;
  selling_location?: string;
}

export interface EditableShopProduct {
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
  old_price?: number | null;
  discount_percent?: number;
  stock: number;
  stock_units?: number;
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
  negotiable?: boolean;
  warranty?: string;
  tags?: string;
  description?: string;
}

interface AddProductModalProps {
  isOpen: boolean;
  shop?: AddProductShopContext | null;
  resolvedUserId: string;
  editingProduct?: EditableShopProduct | null;
  onClose: () => void;
  onSuccess: (
    savedProductName?: string,
    missingColumns?: string[],
    isEdit?: boolean
  ) => Promise<void> | void;
}

export const AddProductModal: React.FC<AddProductModalProps> = ({
  isOpen,
  shop,
  resolvedUserId,
  editingProduct = null,
  onClose,
  onSuccess,
}) => {
  const isEditMode = Boolean(editingProduct?.id);
  const [stockHistory, setStockHistory] = useState<StockHistoryEntry[]>([]);
  const [isLoadingStockHistory, setIsLoadingStockHistory] = useState(false);
  // 1-5 Optional Photos
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [photoToast, setPhotoToast] = useState<{
    type: 'success' | 'info';
    text: string;
  } | null>(null);
  const [isRetryingStorage, setIsRetryingStorage] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const showPhotoToast = (type: 'success' | 'info', text: string) => {
    setPhotoToast({ type, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setPhotoToast(null);
    }, 3500);
  };

  // Locked Category & Selling Location auto-loaded from Merchant Registration profile
  const [directoryBusinessType, setDirectoryBusinessType] = useState<string>('');
  const [directorySellingLocation, setDirectorySellingLocation] = useState<string>('');
  const lockedCategory = useMemo(
    () => resolveMerchantRegistrationCategory(shop, directoryBusinessType),
    [shop, directoryBusinessType]
  );
  const hasMerchantProfile = Boolean(shop && shop.id && lockedCategory);

  const merchantSellingLocation = useMemo(() => {
    const resolved = resolveShopSellingLocation(
      shop,
      directorySellingLocation || shop?.state || NATIONWIDE_SELLING_LOCATION
    );
    return resolved || shop?.state || NATIONWIDE_SELLING_LOCATION;
  }, [shop, directorySellingLocation]);

  const isMerchantNationwide = isNationwideSellingLocation(merchantSellingLocation);
  const merchantSellingState = useMemo(
    () =>
      resolveNigeriaStateFromSellingLocation(
        merchantSellingLocation,
        shop?.state || 'FCT Abuja'
      ),
    [merchantSellingLocation, shop?.state]
  );
  const merchantAvailabilityBadge = useMemo(
    () => formatSellingLocationBadge(merchantSellingLocation),
    [merchantSellingLocation]
  );

  // Core & Smart Fields
  const [name, setName] = useState('');
  const [productType, setProductType] = useState<string>('');
  const [bagWeightChip, setBagWeightChip] = useState<string>('');
  const [customBagWeight, setCustomBagWeight] = useState<string>('');
  const [jerrycanSizeChip, setJerrycanSizeChip] = useState<string>('');
  const [customJerrycanSize, setCustomJerrycanSize] = useState<string>('');
  const [price, setPrice] = useState('');
  const [oldPrice, setOldPrice] = useState('');
  const [stock, setStock] = useState('10');
  const [unlimitedStock, setUnlimitedStock] = useState(false);

  // Brand (searchable + Add New Brand)
  const [brandSearch, setBrandSearch] = useState('');
  const [brand, setBrand] = useState('');
  const [customBrandInput, setCustomBrandInput] = useState('');
  const [isAddingNewBrand, setIsAddingNewBrand] = useState(false);
  const [customBrands, setCustomBrands] = useState<string[]>([]);

  // Condition, Size, Color
  const [condition, setCondition] = useState<'New' | 'Fairly Used' | 'Used'>('New');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');

  // Description & Location
  const [description, setDescription] = useState('');
  const [locationState, setLocationState] = useState(
    isMerchantNationwide ? shop?.state || 'FCT Abuja' : merchantSellingState
  );
  const [locationMarket, setLocationMarket] = useState(
    shop?.market_name || shop?.market || shop?.address || ''
  );

  // Delivery, Negotiable, Warranty, Tags
  const [deliveryInState, setDeliveryInState] = useState(!isMerchantNationwide);
  const [deliveryNationwide, setDeliveryNationwide] = useState(isMerchantNationwide);
  const [pickupOnly, setPickupOnly] = useState(false);
  const [deliveryFee, setDeliveryFee] = useState('');
  const [negotiable, setNegotiable] = useState(false);
  const [warranty, setWarranty] = useState('No Warranty');
  const [tags, setTags] = useState('');

  // Submit / Validation State
  const [formError, setFormError] = useState<string | null>(null);
  const [canRetrySave, setCanRetrySave] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const allBrands = useMemo(() => {
    const merged = Array.from(new Set([...customBrands, ...POPULAR_NIGERIA_BRANDS]));
    const q = brandSearch.toLowerCase().trim();
    if (!q) return merged;
    return merged.filter((b) => b.toLowerCase().includes(q));
  }, [brandSearch, customBrands]);

  const allowedProductTypes = useMemo(
    () => getProductTypesForShopCategory(lockedCategory),
    [lockedCategory]
  );

  // If the shop's locked category loads/changes and current productType isn't allowed for it, reset it
  useEffect(() => {
    if (!productType) return;
    if (!allowedProductTypes.includes(productType)) {
      const sanitized = sanitizeProductTypeForCategory(productType, lockedCategory);
      setProductType(sanitized);
      if (sanitized !== 'Bag') {
        setBagWeightChip('');
        setCustomBagWeight('');
      }
      if (sanitized !== 'Plastic Jerrycan') {
        setJerrycanSizeChip('');
        setCustomJerrycanSize('');
      }
    }
  }, [allowedProductTypes, lockedCategory, productType]);

  const serviceMode = isServiceCategory(lockedCategory);
  const isBagProductType = productType === 'Bag' && allowedProductTypes.includes('Bag');
  const isJerrycanProductType =
    productType === 'Plastic Jerrycan' && allowedProductTypes.includes('Plastic Jerrycan');

  const discountPercent = useMemo(() => {
    const p = parseFloat(price);
    const oldP = parseFloat(oldPrice);
    if (!isNaN(p) && !isNaN(oldP) && oldP > p && p > 0) {
      return Math.round(((oldP - p) / oldP) * 100);
    }
    return 0;
  }, [price, oldPrice]);

  // Auto-load exact Business Type & sellingLocation from directory_businesses if not already present on shop object
  useEffect(() => {
    if (!isOpen || !shop?.id) {
      setDirectoryBusinessType('');
      setDirectorySellingLocation('');
      return;
    }
    const directType = String(shop.business_type || shop.businessType || shop.category || '').trim();
    const directSellingLoc = resolveShopSellingLocation(shop);
    if (directType && directType.toLowerCase() !== 'general') {
      setDirectoryBusinessType(directType);
    }
    if (directSellingLoc) {
      setDirectorySellingLocation(directSellingLoc);
    }
    if (directType && directType.toLowerCase() !== 'general' && directSellingLoc) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data: byShop } = await supabase
          .from('directory_businesses')
          .select('business_type, business_category, sellingLocation, selling_location')
          .eq('shop_id', shop.id)
          .maybeSingle();
        if (!cancelled && byShop) {
          if (byShop.business_type) {
            setDirectoryBusinessType(String(byShop.business_type).trim());
          }
          const dirLoc = String(byShop.sellingLocation || byShop.selling_location || '').trim();
          if (dirLoc) {
            setDirectorySellingLocation(dirLoc);
          }
          if (byShop.business_type && dirLoc) return;
        }
        const ownerLookup = resolvedUserId || shop.owner_id;
        if (ownerLookup) {
          const { data: byOwner } = await supabase
            .from('directory_businesses')
            .select('business_type, business_category, sellingLocation, selling_location')
            .eq('owner_id', ownerLookup)
            .maybeSingle();
          if (!cancelled && byOwner) {
            if (!directType && byOwner.business_type) {
              setDirectoryBusinessType(String(byOwner.business_type).trim());
            }
            const ownerDirLoc = String(
              byOwner.sellingLocation || byOwner.selling_location || ''
            ).trim();
            if (!directSellingLoc && ownerDirLoc) {
              setDirectorySellingLocation(ownerDirLoc);
            }
          }
        }
      } catch {
        // fallback handled by resolveMerchantRegistrationCategory & resolveShopSellingLocation
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    shop?.id,
    shop?.owner_id,
    shop?.business_type,
    shop?.businessType,
    shop?.category,
    shop?.sellingLocation,
    shop?.selling_location,
    resolvedUserId,
  ]);

  // Hydrate form cleanly whenever opening in Create or Edit mode
  useEffect(() => {
    if (!isOpen) return;

    setFormError(null);
    setCanRetrySave(false);
    setPhotoToast(null);
    setBrandSearch('');

    if (editingProduct && editingProduct.id) {
      const existingPhotos: string[] = [];
      if (Array.isArray(editingProduct.images)) {
        editingProduct.images.forEach((u) => {
          if (typeof u === 'string' && u.trim() && !existingPhotos.includes(u.trim())) {
            existingPhotos.push(u.trim());
          }
        });
      }
      if (
        editingProduct.image_url &&
        typeof editingProduct.image_url === 'string' &&
        editingProduct.image_url.trim() &&
        !existingPhotos.includes(editingProduct.image_url.trim())
      ) {
        existingPhotos.unshift(editingProduct.image_url.trim());
      }

      setPhotos(existingPhotos.slice(0, 5));
      setName(editingProduct.name || '');

      const existingProductType = sanitizeProductTypeForCategory(
        editingProduct.productType || editingProduct.product_type || '',
        lockedCategory || editingProduct.category || ''
      );
      setProductType(existingProductType);

      const existingBagWeight = String(
        editingProduct.bagWeight || editingProduct.bag_weight || ''
      ).trim();
      if (existingProductType === 'Bag' && existingBagWeight) {
        if ((BAG_WEIGHT_PRESET_CHIPS as readonly string[]).includes(existingBagWeight)) {
          setBagWeightChip(existingBagWeight);
          setCustomBagWeight('');
        } else {
          setBagWeightChip('Other');
          setCustomBagWeight(existingBagWeight);
        }
      } else {
        setBagWeightChip('');
        setCustomBagWeight('');
      }

      const existingJerrycanSize = String(
        editingProduct.jerrycanSize || editingProduct.jerrycan_size || ''
      ).trim();
      if (existingProductType === 'Plastic Jerrycan' && existingJerrycanSize) {
        if ((JERRYCAN_SIZE_PRESET_CHIPS as readonly string[]).includes(existingJerrycanSize)) {
          setJerrycanSizeChip(existingJerrycanSize);
          setCustomJerrycanSize('');
        } else {
          setJerrycanSizeChip('Other');
          setCustomJerrycanSize(existingJerrycanSize);
        }
      } else {
        setJerrycanSizeChip('');
        setCustomJerrycanSize('');
      }

      setPrice(
        editingProduct.price !== undefined && editingProduct.price !== null
          ? String(editingProduct.price)
          : ''
      );
      setOldPrice(
        editingProduct.old_price && Number(editingProduct.old_price) > Number(editingProduct.price || 0)
          ? String(editingProduct.old_price)
          : ''
      );
      const currentStockNum = Math.max(
        0,
        Math.round(Number(editingProduct.stock ?? editingProduct.stock_units ?? 0))
      );
      setStock(String(currentStockNum));
      setUnlimitedStock(Boolean(editingProduct.unlimited_stock));

      setBrand(editingProduct.brand || '');
      setCondition(
        editingProduct.condition === 'Fairly Used' || editingProduct.condition === 'Used'
          ? editingProduct.condition
          : 'New'
      );
      setSize(editingProduct.size || '');
      setColor(editingProduct.color || '');
      setDescription(editingProduct.description || '');
      setLocationState(
        editingProduct.location_state ||
          (isMerchantNationwide ? shop?.state || 'FCT Abuja' : merchantSellingState)
      );
      setLocationMarket(
        editingProduct.location_market || shop?.market_name || shop?.market || shop?.address || ''
      );
      const delType = String(editingProduct.delivery_type || '').toLowerCase();
      if (delType.includes('pickup')) {
        setPickupOnly(true);
        setDeliveryInState(false);
        setDeliveryNationwide(false);
      } else if (delType) {
        setPickupOnly(false);
        setDeliveryInState(delType.includes('state') || delType.includes('available in'));
        setDeliveryNationwide(delType.includes('nationwide'));
      } else {
        setPickupOnly(false);
        setDeliveryInState(!isMerchantNationwide);
        setDeliveryNationwide(isMerchantNationwide);
      }
      setDeliveryFee(
        editingProduct.delivery_fee && Number(editingProduct.delivery_fee) > 0
          ? String(editingProduct.delivery_fee)
          : ''
      );
      setNegotiable(Boolean(editingProduct.negotiable));
      setWarranty(editingProduct.warranty || 'No Warranty');
      setTags(editingProduct.tags || '');

      // Load Stock History for this product
      let cancelled = false;
      setIsLoadingStockHistory(true);
      fetchStockHistoryForProduct(editingProduct.id, 15)
        .then((rows) => {
          if (!cancelled) setStockHistory(rows);
        })
        .finally(() => {
          if (!cancelled) setIsLoadingStockHistory(false);
        });
      return () => {
        cancelled = true;
      };
    } else {
      // Reset to Create Mode defaults (auto-connected to Merchant Registration sellingLocation)
      setPhotos([]);
      setName('');
      setProductType('');
      setBagWeightChip('');
      setCustomBagWeight('');
      setJerrycanSizeChip('');
      setCustomJerrycanSize('');
      setPrice('');
      setOldPrice('');
      setStock('10');
      setUnlimitedStock(false);
      setBrand('');
      setCondition('New');
      setSize('');
      setColor('');
      setDescription('');
      setLocationState(isMerchantNationwide ? shop?.state || 'FCT Abuja' : merchantSellingState);
      setLocationMarket(shop?.market_name || shop?.market || shop?.address || '');
      setDeliveryInState(!isMerchantNationwide);
      setDeliveryNationwide(isMerchantNationwide);
      setPickupOnly(false);
      setDeliveryFee('');
      setNegotiable(false);
      setWarranty('No Warranty');
      setTags('');
      setStockHistory([]);
      setIsLoadingStockHistory(false);
    }
  }, [
    isOpen,
    editingProduct,
    shop?.state,
    shop?.market_name,
    shop?.market,
    shop?.address,
  ]);

  // Keep Delivery Availability & State auto-synced with Merchant Registration sellingLocation in Create Mode
  useEffect(() => {
    if (!isOpen || isEditMode) return;
    if (isMerchantNationwide) {
      setDeliveryNationwide(true);
      setDeliveryInState(false);
      setPickupOnly(false);
    } else {
      setDeliveryInState(true);
      setDeliveryNationwide(false);
      setPickupOnly(false);
      setLocationState(merchantSellingState);
    }
  }, [isOpen, isEditMode, isMerchantNationwide, merchantSellingState]);

  if (!isOpen) return null;

  const handlePhotoFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remainingSlots = 5 - photos.length;
    if (remainingSlots <= 0) {
      showPhotoToast('info', 'Maximum of 5 product photos reached.');
      return;
    }

    const files = Array.from(fileList).slice(0, remainingSlots);
    setFormError(null);

    const newUrls: string[] = [];
    let storageCount = 0;
    let tempCount = 0;
    let firstError: string | null = null;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadProgress(
        files.length > 1 ? `Optimizing image... (${i + 1}/${files.length})` : 'Optimizing image...'
      );
      const res = await uploadProductImageToSupabase(shop?.id || 'draft', file, photos.length + i);
      if (res.success && res.publicUrl) {
        newUrls.push(res.publicUrl);
        if (res.isBase64Fallback) {
          tempCount += 1;
        } else {
          storageCount += 1;
        }
      } else if (!firstError) {
        firstError = res.error || 'Could not upload photo.';
      }
    }

    setUploadProgress(null);
    if (newUrls.length > 0) {
      setPhotos((prev) => [...prev, ...newUrls].slice(0, 5));
    }

    if (tempCount > 0) {
      showPhotoToast('info', 'Storage not set up yet. Photo saved temporarily.');
    } else if (storageCount > 0) {
      showPhotoToast('success', 'Photo Uploaded ✓');
    } else if (firstError) {
      showPhotoToast('info', firstError);
    }
  };

  const handleRetryUploadToStorage = async () => {
    if (isRetryingStorage) return;
    const inlineIndices = photos
      .map((url, idx) => (url.startsWith('data:image/') ? idx : -1))
      .filter((idx) => idx >= 0);

    if (inlineIndices.length === 0) return;

    setIsRetryingStorage(true);
    setUploadProgress('Retrying Storage...');
    const updated = [...photos];
    let upgradedCount = 0;
    let remainingInline = 0;

    for (const idx of inlineIndices) {
      const res = await retryInlineProductImageToSupabase(shop?.id || 'draft', updated[idx], idx);
      if (res.success && res.publicUrl) {
        updated[idx] = res.publicUrl;
        upgradedCount += 1;
      } else {
        remainingInline += 1;
      }
    }

    setPhotos(updated);
    setUploadProgress(null);
    setIsRetryingStorage(false);

    if (remainingInline === 0 && upgradedCount > 0) {
      showPhotoToast('success', 'Photo Uploaded ✓');
    } else if (upgradedCount > 0) {
      showPhotoToast('info', `${upgradedCount} uploaded. Remaining photos saved temporarily.`);
    } else {
      showPhotoToast('info', 'Storage not set up yet. Photo saved temporarily.');
    }
  };

  const handleRemovePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSetMainPhoto = (index: number) => {
    if (index <= 0 || index >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      const [picked] = copy.splice(index, 1);
      return [picked, ...copy];
    });
  };

  const handleMovePhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    setPhotos((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleConfirmAddCustomBrand = () => {
    const clean = customBrandInput.trim();
    if (!clean) return;
    setCustomBrands((prev) => (prev.includes(clean) ? prev : [clean, ...prev]));
    setBrand(clean);
    setCustomBrandInput('');
    setIsAddingNewBrand(false);
  };

  const performSave = async () => {
    if (isSaving) return;
    setFormError(null);
    setCanRetrySave(false);

    if (!shop || !shop.id || !lockedCategory) {
      setFormError('Please complete Merchant Registration first');
      return;
    }

    if (shop.status && shop.status !== 'active') {
      setFormError('Your shop is waiting for Admin approval. You cannot add products yet.');
      return;
    }

    if (!name.trim()) {
      setFormError('Product Name is required.');
      return;
    }

    if (!productType.trim() || !allowedProductTypes.includes(productType.trim())) {
      setFormError('Please select a valid Product Type for your Shop Category.');
      return;
    }

    const resolvedBagWeight =
      productType === 'Bag'
        ? bagWeightChip === 'Other'
          ? customBagWeight.trim()
          : bagWeightChip.trim()
        : '';

    if (productType === 'Bag' && !resolvedBagWeight) {
      setFormError('Please select or enter a Bag Size / Weight.');
      return;
    }

    const resolvedJerrycanSize =
      productType === 'Plastic Jerrycan'
        ? jerrycanSizeChip === 'Other'
          ? customJerrycanSize.trim()
          : jerrycanSizeChip.trim()
        : '';

    if (productType === 'Plastic Jerrycan' && !resolvedJerrycanSize) {
      setFormError('Please select or enter a Jerrycan Size / Capacity.');
      return;
    }

    const priceNum = parseFloat(price);
    if (isNaN(priceNum) || priceNum <= 0) {
      setFormError('Please enter a valid selling Price (₦).');
      return;
    }

    const oldPriceNum = parseFloat(oldPrice);
    if (!isNaN(oldPriceNum) && oldPriceNum > 0 && oldPriceNum <= priceNum) {
      setFormError('Old Price must be higher than the selling Price to show a discount.');
      return;
    }

    if (!serviceMode && !unlimitedStock) {
      const st = parseInt(stock, 10);
      if (isNaN(st) || st < 0) {
        setFormError('Please enter valid Stock Units or turn on Unlimited Stock.');
        return;
      }
    }

    const effectiveCategory = normalizeMarketCategory(lockedCategory, name.trim());

    const deliveryModes: string[] = [];
    if (pickupOnly) {
      deliveryModes.push('Pickup Only');
    } else {
      if (deliveryInState) {
        deliveryModes.push(locationState ? `Available in ${locationState}` : 'Available in State');
      }
      if (deliveryNationwide) deliveryModes.push('Nationwide');
    }
    const deliveryTypeStr = deliveryModes.join(', ') || 'Available in State';
    const deliveryFeeNum = !pickupOnly && deliveryFee.trim() ? parseFloat(deliveryFee) || 0 : 0;

    const parsedStock = parseInt(stock, 10);
    const finalStock =
      serviceMode || unlimitedStock ? 999 : Math.max(0, Number.isNaN(parsedStock) ? 0 : parsedStock);
    const mainPhoto = photos[0] || getCategoryPlaceholderImage(effectiveCategory);
    const imagesArray = photos.length > 0 ? photos : [];
    const safeDescription = description.trim() || '';
    const safeOldPrice = !isNaN(oldPriceNum) && oldPriceNum > priceNum ? oldPriceNum : null;
    const safeState = locationState || merchantSellingState || shop.state || null;
    const safeMarket = locationMarket.trim() || null;
    const safeSellingLocation =
      merchantSellingLocation ||
      resolveShopSellingLocation(shop, safeState || NATIONWIDE_SELLING_LOCATION);
    const safeProductType = productType.trim();
    const safeBagWeight = productType === 'Bag' ? resolvedBagWeight : null;
    const safeJerrycanSize = productType === 'Plastic Jerrycan' ? resolvedJerrycanSize : null;

    setIsSaving(true);

    const fullPayload: Record<string, any> = {
      ...(isEditMode
        ? {}
        : {
            shop_id: shop.id,
            owner_id: resolvedUserId || shop.owner_id,
          }),
      name: name.trim(),
      description: safeDescription,
      price: priceNum,
      old_price: safeOldPrice,
      discount_percent: discountPercent,
      stock: finalStock,
      stock_units: finalStock,
      unlimited_stock: serviceMode || unlimitedStock,
      image_url: mainPhoto,
      images: imagesArray,
      category: effectiveCategory,
      sub_category: null,
      productType: safeProductType,
      product_type: safeProductType,
      bagWeight: safeBagWeight,
      bag_weight: safeBagWeight,
      jerrycanSize: safeJerrycanSize,
      jerrycan_size: safeJerrycanSize,
      brand: brand.trim() || null,
      condition: serviceMode ? 'New' : condition,
      size:
        size.trim() ||
        (safeBagWeight
          ? `${safeBagWeight} Bag`
          : safeJerrycanSize
          ? `${safeJerrycanSize} Jerrycan`
          : null),
      color: color.trim() || null,
      state: safeState,
      location_state: safeState,
      market_name: safeMarket,
      location_market: safeMarket,
      sellingLocation: safeSellingLocation,
      selling_location: safeSellingLocation,
      delivery_fee: deliveryFeeNum,
      delivery_type: deliveryTypeStr,
      negotiable,
      warranty: warranty && warranty !== 'No Warranty' ? warranty : null,
      return_policy: '7 Days Return if not as described',
      tags: tags.trim() || null,
      is_active: true,
      is_visible: true,
      status: 'active',
    };

    // 1. Inspect live DB columns first so we never send unknown columns
    const knownDbCols = await fetchProductsTableColumns();
    const skippedCols: string[] = [];
    const activePayload: Record<string, any> = {};

    if (knownDbCols && knownDbCols.length > 0) {
      const colSet = new Set(knownDbCols);
      for (const [k, v] of Object.entries(fullPayload)) {
        if (colSet.has(k)) {
          activePayload[k] = v;
        } else {
          skippedCols.push(k);
        }
      }
      if (skippedCols.length > 0) {
        console.warn('[AddProduct] Missing DB columns skipped before save:', skippedCols);
      }
    } else {
      Object.assign(activePayload, fullPayload);
    }

    // 2. UPDATE existing row in Edit mode OR INSERT new row in Create mode (NEVER duplicates on Edit!)
    let savedRow: any = null;
    let finalErr: any = null;
    const runtimeMissingCols = [...skippedCols];

    for (let attempt = 0; attempt < 32; attempt++) {
      const { data, error } = isEditMode && editingProduct?.id
        ? await supabase
            .from('products')
            .update(activePayload)
            .eq('id', editingProduct.id)
            .eq('shop_id', shop.id)
            .select()
            .single()
        : await supabase
            .from('products')
            .insert(activePayload)
            .select()
            .single();

      if (!error && data) {
        savedRow = data;
        finalErr = null;
        break;
      }

      const errMsg = String(error?.message || '');
      const missingCol = extractMissingColumnName(errMsg);

      if (missingCol && Object.prototype.hasOwnProperty.call(activePayload, missingCol)) {
        console.warn(`[AddProduct] Missing column detected in products schema: "${missingCol}"`);
        if (!runtimeMissingCols.includes(missingCol)) {
          runtimeMissingCols.push(missingCol);
        }
        delete activePayload[missingCol];
        continue;
      }

      finalErr = error;
      break;
    }

    if (finalErr || !savedRow) {
      setIsSaving(false);
      setCanRetrySave(true);
      const errText = String(finalErr?.message || 'Unable to save product right now.');
      setFormError(`Could not save product: ${errText}`);
      return;
    }

    // Record stock history if stock changed during Edit
    if (isEditMode && editingProduct?.id && !serviceMode && !unlimitedStock) {
      const previousStock = Math.max(
        0,
        Math.round(Number(editingProduct.stock ?? editingProduct.stock_units ?? 0))
      );
      if (finalStock !== previousStock) {
        await recordStockHistoryEntry({
          productId: editingProduct.id,
          shopId: shop.id,
          oldStock: previousStock,
          addedQty: finalStock - previousStock,
          newStock: finalStock,
          note: 'Edited stock in Edit Product',
        });
      }
    }

    // Save full metadata supplement so all photos, old_price, description, productType, bagWeight, jerrycanSize, brand, size, color display immediately
    saveProductMetaSupplement(savedRow.id, {
      description: safeDescription,
      images: imagesArray,
      image_url: mainPhoto,
      old_price: safeOldPrice,
      discount_percent: discountPercent,
      stock_units: finalStock,
      unlimited_stock: serviceMode || unlimitedStock,
      category: effectiveCategory,
      sub_category: null,
      productType: safeProductType,
      product_type: safeProductType,
      bagWeight: safeBagWeight,
      bag_weight: safeBagWeight,
      jerrycanSize: safeJerrycanSize,
      jerrycan_size: safeJerrycanSize,
      brand: brand.trim() || null,
      condition: serviceMode ? 'New' : condition,
      size:
        size.trim() ||
        (safeBagWeight
          ? `${safeBagWeight} Bag`
          : safeJerrycanSize
          ? `${safeJerrycanSize} Jerrycan`
          : null),
      color: color.trim() || null,
      state: safeState,
      location_state: safeState,
      market_name: safeMarket,
      location_market: safeMarket,
      sellingLocation: safeSellingLocation,
      selling_location: safeSellingLocation,
      delivery_fee: deliveryFeeNum,
      delivery_type: deliveryTypeStr,
      negotiable,
      warranty: warranty && warranty !== 'No Warranty' ? warranty : null,
      return_policy: '7 Days Return if not as described',
      tags: tags.trim() || null,
    });
    saveSellingLocationSupplement(`product:${savedRow.id}`, safeSellingLocation);

    invalidateAllProductCaches(savedRow.id);

    const savedName = name.trim();
    await onSuccess(savedName, runtimeMissingCols, isEditMode);

    setPhotos([]);
    setName('');
    setProductType('');
    setBagWeightChip('');
    setCustomBagWeight('');
    setJerrycanSizeChip('');
    setCustomJerrycanSize('');
    setPrice('');
    setOldPrice('');
    setDescription('');
    setTags('');
    setPhotoToast(null);
    setCanRetrySave(false);
    setIsSaving(false);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performSave();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-3xl p-4 w-full max-w-md shadow-2xl space-y-3 text-xs max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div>
            <h3 className="text-sm font-black text-slate-900">
              {isEditMode ? 'Edit Product' : 'Add New Product'}
            </h3>
            <p className="text-[10px] text-slate-500">
              {shop?.name || 'Merchant Shop'} • {isEditMode ? 'Updates existing listing & preserves order history' : 'Nigerian Market Listing'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* ================= LOCKED SHOP CATEGORY FROM MERCHANT REGISTRATION ================= */}
          {!hasMerchantProfile ? (
            <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="text-xs font-black">Please complete Merchant Registration first</span>
            </div>
          ) : (
            <div className="p-2.5 rounded-2xl bg-purple-50 border border-purple-200 flex items-center justify-between gap-2 select-none">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-purple-600/15 text-[#AF2EBF] flex items-center justify-center shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-black text-purple-950 leading-tight truncate">
                    Your Shop Category: {lockedCategory} 🔒
                  </p>
                  <p className="text-[9.5px] font-semibold text-purple-700/80">
                    Auto-loaded from your Merchant Registration profile (read-only)
                  </p>
                </div>
              </div>
            </div>
          )}

          {serviceMode && hasMerchantProfile && (
            <div className="px-2.5 py-1.5 rounded-xl bg-purple-100 text-purple-900 text-[10px] font-bold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#AF2EBF] shrink-0" />
              <span>Service Mode: No stock limit required. Buyers see &ldquo;Book Service&rdquo;.</span>
            </div>
          )}
          {photoToast && (
            <div
              className={`px-3 py-2 rounded-xl font-bold text-[11px] flex items-center gap-1.5 shadow-sm ${
                photoToast.type === 'success'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-amber-200 border border-slate-700'
              }`}
            >
              {photoToast.type === 'success' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-300" />
              )}
              <span>{photoToast.text}</span>
            </div>
          )}

          {formError && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold text-[11px] space-y-1.5">
              <div className="flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>{formError}</span>
              </div>
              {canRetrySave && (
                <button
                  type="button"
                  onClick={performSave}
                  disabled={isSaving}
                  className="px-2.5 py-1 rounded-lg bg-[#AF2EBF] text-white font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${isSaving ? 'animate-spin' : ''}`} />
                  <span>Retry Save</span>
                </button>
              )}
            </div>
          )}

          {/* ================= 1. PRODUCT PHOTOS (OPTIONAL, 1 TO 5) ================= */}
          <div className="p-3 bg-purple-50/70 border border-purple-200/80 rounded-2xl space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-purple-950">
                Product Photos (Optional) - {photos.length}/5
              </span>
              <div className="flex items-center gap-2">
                {uploadProgress && (
                  <span className="text-[10px] font-bold text-[#AF2EBF] flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{uploadProgress}</span>
                  </span>
                )}
                {!uploadProgress && photos.some((p) => p.startsWith('data:image/')) && (
                  <button
                    type="button"
                    onClick={handleRetryUploadToStorage}
                    disabled={isRetryingStorage}
                    className="px-2 py-0.5 rounded-lg bg-[#AF2EBF] hover:bg-[#9722a5] text-white text-[9.5px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-2.5 h-2.5 ${isRetryingStorage ? 'animate-spin' : ''}`} />
                    <span>Retry Upload to Storage</span>
                  </button>
                )}
              </div>
            </div>

            {/* 5 Boxes in a Row */}
            <div className="grid grid-cols-5 gap-1.5">
              {[0, 1, 2, 3, 4].map((slotIdx) => {
                const photoUrl = photos[slotIdx];
                if (photoUrl) {
                  return (
                    <div
                      key={slotIdx}
                      draggable
                      onDragStart={() => setDragIndex(slotIdx)}
                      onDragOver={(ev) => ev.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null && dragIndex !== slotIdx) {
                          setPhotos((prev) => {
                            const copy = [...prev];
                            const [moved] = copy.splice(dragIndex, 1);
                            copy.splice(slotIdx, 0, moved);
                            return copy;
                          });
                        }
                        setDragIndex(null);
                      }}
                      className={`relative h-[74px] rounded-xl overflow-hidden border-2 bg-slate-900 group ${
                        slotIdx === 0 ? 'border-[#ff6b00]' : 'border-purple-300'
                      }`}
                    >
                      <img
                        src={getThumbnailUrl(photoUrl)}
                        alt={`Product ${slotIdx + 1}`}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />

                      {slotIdx === 0 ? (
                        <span className="absolute top-0.5 left-0.5 px-1 py-0.2 rounded bg-[#ff6b00] text-white text-[7.5px] font-black uppercase">
                          Main
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetMainPhoto(slotIdx)}
                          className="absolute top-0.5 left-0.5 px-1 py-0.2 rounded bg-black/75 text-amber-300 text-[7px] font-bold hover:bg-[#ff6b00] hover:text-white cursor-pointer"
                          title="Set as Main photo"
                        >
                          Main
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(slotIdx)}
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-rose-600 cursor-pointer"
                        aria-label="Delete photo"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>

                      {/* Reorder arrows */}
                      <div className="absolute bottom-0.5 left-0.5 right-0.5 flex items-center justify-between px-0.5">
                        <button
                          type="button"
                          disabled={slotIdx === 0}
                          onClick={() => handleMovePhoto(slotIdx, -1)}
                          className="w-4 h-4 rounded bg-black/70 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"
                          title="Move Left"
                        >
                          <ChevronLeft className="w-2.5 h-2.5" />
                        </button>
                        <button
                          type="button"
                          disabled={slotIdx >= photos.length - 1}
                          onClick={() => handleMovePhoto(slotIdx, 1)}
                          className="w-4 h-4 rounded bg-black/70 text-white flex items-center justify-center disabled:opacity-30 cursor-pointer"
                          title="Move Right"
                        >
                          <ChevronRight className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <label
                    key={slotIdx}
                    className="h-[74px] rounded-xl border-2 border-dashed border-purple-300 hover:border-[#AF2EBF] bg-white flex flex-col items-center justify-center cursor-pointer transition text-purple-600 hover:bg-purple-50/50"
                  >
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={(ev) => {
                        handlePhotoFilesSelected(ev.target.files);
                        ev.target.value = '';
                      }}
                    />
                    <Plus className="w-4 h-4" />
                    <span className="text-[8px] font-bold text-slate-400 mt-0.5">
                      {slotIdx === 0 && photos.length === 0 ? 'Main' : `#${slotIdx + 1}`}
                    </span>
                  </label>
                );
              })}
            </div>

            <p className="text-[10px] text-purple-800 leading-tight">
              First photo is the main photo buyers will see. Add up to 5 - front, back, side, inside, receipt.
            </p>
          </div>

          {/* ================= 2. PRODUCT NAME ================= */}
          <div>
            <label className="block text-[11px] font-bold text-slate-800 mb-1">
              Product Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Samsung Galaxy A15, Royal Stallion 50kg Rice..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>

          {/* ================= 3. PRODUCT TYPE & CONDITIONAL BAG SIZE / WEIGHT ================= */}
          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1 flex items-center gap-1">
                <Package className="w-3.5 h-3.5 text-[#AF2EBF]" />
                <span>
                  Product Type <span className="text-rose-500">*</span>
                </span>
              </label>
              <select
                required
                value={productType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setProductType(nextType);
                  if (nextType !== 'Bag') {
                    setBagWeightChip('');
                    setCustomBagWeight('');
                  }
                  if (nextType !== 'Plastic Jerrycan') {
                    setJerrycanSizeChip('');
                    setCustomJerrycanSize('');
                  }
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
              >
                <option value="">-- Select Product Type --</option>
                {allowedProductTypes.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              {lockedCategory && (
                <p className="text-[10px] text-slate-500 mt-1">
                  Showing product types for <strong className="text-slate-700">{lockedCategory}</strong>
                </p>
              )}
            </div>

            {isBagProductType && (
              <div className="p-2.5 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2">
                <label className="block text-[11px] font-bold text-purple-950">
                  Bag Size / Weight <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {BAG_WEIGHT_ALL_CHIPS.map((chip) => {
                    const isSelected = bagWeightChip === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          setBagWeightChip(chip);
                          if (chip !== 'Other') {
                            setCustomBagWeight('');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition cursor-pointer ${
                          isSelected
                            ? 'bg-[#AF2EBF] text-white border-[#AF2EBF] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>

                {bagWeightChip === 'Other' && (
                  <input
                    type="text"
                    required
                    placeholder="Type your own weight e.g. 75kg"
                    value={customBagWeight}
                    onChange={(e) => setCustomBagWeight(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  />
                )}
              </div>
            )}

            {isJerrycanProductType && (
              <div className="p-2.5 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2">
                <label className="block text-[11px] font-bold text-purple-950">
                  Jerrycan Size / Capacity <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {JERRYCAN_SIZE_ALL_CHIPS.map((chip) => {
                    const isSelected = jerrycanSizeChip === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          setJerrycanSizeChip(chip);
                          if (chip !== 'Other') {
                            setCustomJerrycanSize('');
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-black border transition cursor-pointer ${
                          isSelected
                            ? 'bg-[#AF2EBF] text-white border-[#AF2EBF] shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>

                {jerrycanSizeChip === 'Other' && (
                  <input
                    type="text"
                    required
                    placeholder="Type your own size e.g. 30 Litre"
                    value={customJerrycanSize}
                    onChange={(e) => setCustomJerrycanSize(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  />
                )}
              </div>
            )}
          </div>

          {/* ================= 4. PRICE, OLD PRICE (-% OFF), STOCK ================= */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                Selling Price (₦) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                placeholder="185000"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-800">Old Price (₦)</label>
                {discountPercent > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-[#ff6b00] text-white text-[9px] font-black">
                    -{discountPercent}% OFF
                  </span>
                )}
              </div>
              <input
                type="number"
                placeholder="Optional e.g. 200000"
                value={oldPrice}
                onChange={(e) => setOldPrice(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
          </div>

          {/* Stock Units + Unlimited Toggle */}
          {!serviceMode && (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  Stock Units {!unlimitedStock && <span className="text-rose-500">*</span>}
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={unlimitedStock}
                  value={unlimitedStock ? '' : stock}
                  placeholder={unlimitedStock ? 'Unlimited Stock' : '10'}
                  onChange={(e) => setStock(e.target.value)}
                  required={!unlimitedStock}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 disabled:opacity-50 focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>
              <button
                type="button"
                onClick={() => setUnlimitedStock((u) => !u)}
                className={`h-[34px] px-2.5 rounded-xl border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                  unlimitedStock
                    ? 'bg-purple-600 text-white border-purple-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <InfinityIcon className="w-3.5 h-3.5" />
                <span>Unlimited</span>
              </button>
            </div>
          )}

          {/* ================= 5. BRAND (SEARCHABLE + ADD NEW BRAND) & CONDITION ================= */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-800">Brand (Optional)</label>
                <button
                  type="button"
                  onClick={() => setIsAddingNewBrand((v) => !v)}
                  className="text-[10px] font-bold text-[#AF2EBF] hover:underline cursor-pointer"
                >
                  {isAddingNewBrand ? 'Select List' : '+ Add New Brand'}
                </button>
              </div>
              {isAddingNewBrand ? (
                <div className="flex gap-1">
                  <input
                    type="text"
                    placeholder="Enter brand name"
                    value={customBrandInput}
                    onChange={(e) => setCustomBrandInput(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleConfirmAddCustomBrand}
                    className="px-2.5 py-1.5 rounded-xl bg-[#AF2EBF] text-white font-bold text-[10px] cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              ) : (
                <div className="space-y-1">
                  <input
                    type="text"
                    placeholder="Filter brands..."
                    value={brandSearch}
                    onChange={(e) => setBrandSearch(e.target.value)}
                    className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[10px] text-slate-700"
                  />
                  <select
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                  >
                    <option value="">-- Select Brand (Optional) --</option>
                    {allBrands.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {!serviceMode && (
              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">Condition</label>
                <div className="grid grid-cols-3 gap-1">
                  {(['New', 'Fairly Used', 'Used'] as const).map((cond) => (
                    <button
                      key={cond}
                      type="button"
                      onClick={() => setCondition(cond)}
                      className={`py-2 px-1 rounded-xl text-[10px] font-bold border transition cursor-pointer ${
                        condition === cond
                          ? 'bg-[#AF2EBF] text-white border-[#AF2EBF]'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {cond}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* ================= 6. SIZE & COLOR ================= */}
          {!serviceMode && (
            <div className="space-y-2 p-2.5 bg-slate-50 border border-slate-200 rounded-2xl">
              <div>
                <label className="block text-[10px] font-bold text-slate-700 mb-1">
                  Size / Weight (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. L, 42, 500g, 50kg Bag..."
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 mb-1.5"
                />
                <div className="flex flex-wrap gap-1">
                  {PRODUCT_SIZE_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setSize((prev) => (prev === chip ? '' : chip))}
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border cursor-pointer ${
                        size === chip
                          ? 'bg-[#AF2EBF] text-white border-[#AF2EBF]'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 mb-1">
                  Color (Optional){color ? `: ${color}` : ''}
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRODUCT_COLOR_OPTIONS.map((c) => {
                    const active = color === c.name;
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => setColor(active ? '' : c.name)}
                        title={c.name}
                        className={`flex items-center gap-1 px-1.5 py-1 rounded-full border text-[9px] font-bold cursor-pointer ${
                          active
                            ? 'border-[#AF2EBF] bg-purple-100 text-purple-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                          style={{ background: c.hex }}
                        />
                        <span>{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ================= 7. DESCRIPTION (MIN 10 CHARS) ================= */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-800">
                Description
              </label>
              <span className="text-[9.5px] text-slate-400">Optional details ({description.trim().length})</span>
            </div>
            <textarea
              rows={3}
              placeholder="Describe your product - size, material, warranty..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>

          {/* ================= 8. LOCATION / MARKET (AUTO-FILLED FROM SHOP) ================= */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#ff6b00]" />
                <span>State</span>
              </label>
              <select
                value={locationState}
                onChange={(e) => setLocationState(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
              >
                {NIGERIA_STATES_ALL.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-700 mb-1">Market / Area</label>
              <input
                type="text"
                placeholder="e.g. Wuse Market"
                value={locationMarket}
                onChange={(e) => setLocationMarket(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
              />
            </div>
          </div>

          {/* ================= 9. DELIVERY, NEGOTIABLE, WARRANTY, RETURN POLICY, TAGS ================= */}
          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[10px] font-bold text-slate-700 flex items-center gap-1">
                  <Truck className="w-3 h-3 text-purple-600" />
                  <span>Delivery Availability</span>
                </span>
                {!isMerchantNationwide && merchantAvailabilityBadge && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[9.5px] font-black">
                    {merchantAvailabilityBadge}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2 text-[10px] font-bold text-slate-700">
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deliveryInState}
                    disabled={pickupOnly}
                    onChange={(e) => setDeliveryInState(e.target.checked)}
                  />
                  <span>In State</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deliveryNationwide}
                    disabled={pickupOnly}
                    onChange={(e) => setDeliveryNationwide(e.target.checked)}
                  />
                  <span>Nationwide</span>
                </label>
                <label className="inline-flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pickupOnly}
                    onChange={(e) => setPickupOnly(e.target.checked)}
                  />
                  <span>Pickup Only</span>
                </label>
              </div>
              {!pickupOnly && (
                <input
                  type="number"
                  placeholder="Delivery Fee (₦) - Optional e.g. 2000"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                  className="mt-1.5 w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900"
                />
              )}
              <p className="mt-1.5 text-[10px] font-semibold text-purple-800 bg-purple-50/90 border border-purple-200/80 rounded-lg px-2 py-1 flex items-center gap-1 select-none">
                <Lock className="w-3 h-3 text-[#AF2EBF] shrink-0" />
                <span>From your Merchant Registration: Selling in {merchantSellingLocation}</span>
              </p>
            </div>

            {/* Price Negotiable Toggle */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
              <div className="flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-[#AF2EBF] shrink-0" />
                <span className="text-[10.5px] font-bold text-slate-800">
                  Price Negotiable - Allow buyer to chat for price
                </span>
              </div>
              <button
                type="button"
                onClick={() => setNegotiable((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-black transition cursor-pointer shrink-0 ${
                  negotiable
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {negotiable ? 'ON' : 'OFF'}
              </button>
            </div>

            {/* Warranty & Tags */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/80">
              <div>
                <label className="block text-[10px] font-bold text-slate-700 mb-1">
                  Warranty (Optional)
                </label>
                <select
                  value={warranty}
                  onChange={(e) => setWarranty(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-900"
                >
                  {WARRANTY_OPTIONS.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Tag className="w-3 h-3 text-slate-500" />
                  <span>Tags / Keywords</span>
                </label>
                <input
                  type="text"
                  placeholder="rice, parboiled, 50kg"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-[10px] text-emerald-700 font-bold">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Return Policy: 7 Days Return if not as described</span>
            </div>
          </div>

          {/* Stock History Section (shown in Edit Mode) */}
          {isEditMode && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-slate-800 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#AF2EBF]" />
                  <span>Stock History</span>
                </span>
                <span className="text-[10px] font-bold text-slate-500">
                  {stockHistory.length} {stockHistory.length === 1 ? 'record' : 'records'}
                </span>
              </div>

              {isLoadingStockHistory ? (
                <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 py-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Loading stock history...</span>
                </div>
              ) : stockHistory.length === 0 ? (
                <p className="text-[10.5px] text-slate-500">
                  No stock changes recorded yet. Use + Add Stock or update Stock above to log inventory changes.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {stockHistory.map((entry) => {
                    const isAdd = entry.added_qty >= 0;
                    const formattedDate = new Date(entry.created_at).toLocaleString('en-NG', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    });
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-[10.5px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded font-black text-[9.5px] ${
                                isAdd
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-700'
                              }`}
                            >
                              {isAdd ? `+${entry.added_qty}` : entry.added_qty}
                            </span>
                            <span className="font-bold text-slate-800">
                              {entry.old_stock} &rarr; {entry.new_stock}
                            </span>
                            {entry.cost_price && entry.cost_price > 0 && (
                              <span className="text-[9.5px] font-semibold text-purple-700">
                                @ ₦{Number(entry.cost_price).toLocaleString()}
                              </span>
                            )}
                          </div>
                          {entry.note && (
                            <p className="text-[9.5px] text-slate-500 truncate">{entry.note}</p>
                          )}
                        </div>
                        <span className="text-[9px] text-slate-400 shrink-0 text-right">
                          {formattedDate}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Submit Purple Button */}
          <button
            type="submit"
            disabled={!hasMerchantProfile || isSaving || Boolean(uploadProgress)}
            className="w-full py-3 bg-[#AF2EBF] hover:bg-[#9722a5] disabled:opacity-60 text-white font-black rounded-2xl shadow-md shadow-purple-900/20 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{isEditMode ? 'Updating Product...' : 'Saving...'}</span>
              </>
            ) : isEditMode ? (
              <>
                <Save className="w-4 h-4" />
                <span>Save Changes</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Add Product</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
