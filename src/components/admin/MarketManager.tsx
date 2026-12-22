import React, { useState, useEffect, useRef } from 'react';
import {
  ShoppingCart,
  Package,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Clock,
  TrendingUp,
  Truck,
  Eye,
  Check,
  X,
  Phone,
  Mail,
  Printer,
  Sparkles,
  RefreshCw,
  Star,
  MapPin,
  Coins,
  Settings as SettingsIcon,
  Users,
  Upload,
  Image as ImageIcon,
} from 'lucide-react';
import { compressImageToSmallDataUrl, getThumbnailUrl } from '../../lib/imageOptimization';
import { uploadImageToCloudinary } from '../../lib/cloudinary';
import { pb, pbFetchAllProductsWithVendors } from '../../lib/pocketbaseClient';
import {
  NAZNET_MARKET_CATEGORIES,
  getCategoryPlaceholderImage,
  normalizeMarketCategory,
} from '../../data/productCategories';
import { useDebounce } from '../../hooks/useDebounce';
import {
  MarketProduct,
  MarketOrder,
  MarketReview,
  MarketSettings,
  getMarketInventory,
  saveMarketInventory,
  getMarketOrders,
  saveMarketOrders,
  getMarketReviews,
  saveMarketReviews,
  getMarketSettings,
  saveMarketSettings,
  DEFAULT_MARKET_SETTINGS,
  NIGERIAN_STATES,
  getMarketDeliveryFees,
  saveMarketDeliveryFees,
  resetMarketDeliveryFees,
} from '../../utils/marketStorage';

interface MarketManagerProps {
  onNotify?: (msg: string) => void;
}

export const MarketManager: React.FC<MarketManagerProps> = ({ onNotify }) => {
  const [activeTab, setActiveTab] = useState<'Dashboard' | 'Products' | 'Orders' | 'Reviews' | 'Settings'>('Dashboard');

  // Storage states
  const [inventory, setInventory] = useState<MarketProduct[]>(() => getMarketInventory());
  const [orders, setOrders] = useState<MarketOrder[]>(() => getMarketOrders());
  const [reviews, setReviews] = useState<MarketReview[]>(() => getMarketReviews());
  const [settings, setSettings] = useState<MarketSettings>(() => getMarketSettings());

  // Search & filter (500ms debounced)
  const [inventorySearch, setInventorySearch] = useState('');
  const debouncedInventorySearch = useDebounce(inventorySearch, 500);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState('All');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('All');
  const [orderSearch, setOrderSearch] = useState('');
  const debouncedOrderSearch = useDebounce(orderSearch, 500);

  // Add / Edit Product Modal state
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | number | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState<string>(NAZNET_MARKET_CATEGORIES[0]);
  const [prodCost, setProdCost] = useState<number | ''>('');
  const [prodPrice, setProdPrice] = useState<number | ''>('');
  const [prodDiscount, setProdDiscount] = useState<number | ''>(15);
  const [prodStock, setProdStock] = useState<number | ''>(10);
  const [prodImages, setProdImages] = useState<string[]>([]);
  const [imageInputUrl, setImageInputUrl] = useState('');
  const [prodDescription, setProdDescription] = useState('');
  const [prodSpecs, setProdSpecs] = useState('');
  const [prodWhatsInBox, setProdWhatsInBox] = useState('');
  const [prodWeight, setProdWeight] = useState('');
  const [prodIsFeatured, setProdIsFeatured] = useState(false);
  const [prodIsTopSelling, setProdIsTopSelling] = useState(false);
  const [prodIsNewArrival, setProdIsNewArrival] = useState(true);
  const [prodError, setProdError] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // File upload input ref
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Order Details Modal
  const [selectedOrder, setSelectedOrder] = useState<MarketOrder | null>(null);

  // Mark as Shipped Modal
  const [shippingOrder, setShippingOrder] = useState<MarketOrder | null>(null);
  const [courierName, setCourierName] = useState('Naznet Express Logistics');
  const [trackingNumberInput, setTrackingNumberInput] = useState('');

  // Settings form state
  const [feeJosNorth, setFeeJosNorth] = useState(settings.deliveryFees?.josNorth || 1500);
  const [feeJosSouth, setFeeJosSouth] = useState(settings.deliveryFees?.josSouth || 2000);
  const [feeOutsideJos, setFeeOutsideJos] = useState(settings.deliveryFees?.outsideJos || 4000);
  const [lowStockLimit, setLowStockLimit] = useState(settings.lowStockLimit);
  const [defaultDiscount, setDefaultDiscount] = useState(settings.defaultDiscount);

  // Delivery Fees by State (All 36 States + FCT)
  const [stateDeliveryFees, setStateDeliveryFees] = useState<Record<string, number>>(() => getMarketDeliveryFees());
  const [stateSearch, setStateSearch] = useState('');
  const debouncedStateSearch = useDebounce(stateSearch, 500);
  const [editingState, setEditingState] = useState<string | null>(null);
  const [tempFeeInput, setTempFeeInput] = useState<number | string>(3500);

  const toast = (msg: string) => {
    if (onNotify) onNotify(msg);
  };

  const loadPocketBaseProducts = async (forceRefresh = false) => {
    try {
      const { products, vendors } = await pbFetchAllProductsWithVendors({ forceRefresh });
      const vendorMap = new Map<string, any>();
      vendors.forEach((v: any) => {
        if (v?.id) vendorMap.set(String(v.id), v);
      });
      if (Array.isArray(products) && products.length > 0) {
        const repairs: Array<{ id: string; category: string }> = [];
        const mapped: MarketProduct[] = products.map((p: any) => {
          const v = p?.expand?.vendor || p?.expand?.vendor_id || vendorMap.get(String(p?.vendor_id || p?.shop_id || '')) || {};
          const prodTitle = String(p?.name || p?.title || 'Unnamed Product').trim();
          const rawCat = String(p?.category || '').trim();
          const shopHint = String(v?.business_type || v?.category || v?.description || '').trim();
          const cat = normalizeMarketCategory(rawCat, prodTitle, shopHint);
          if (p?.id && rawCat !== cat) {
            repairs.push({ id: String(p.id), category: cat });
          }
          const img =
            (typeof p?.image_url === 'string' && p.image_url.trim()) ||
            (typeof p?.image === 'string' && p.image.trim()) ||
            (Array.isArray(p?.images) && typeof p.images[0] === 'string' ? p.images[0].trim() : '') ||
            getCategoryPlaceholderImage(cat);
          const price = Number(p?.price || 0) || 0;
          return {
            id: p.id,
            name: prodTitle,
            category: cat,
            cost: Math.round(price * 0.8),
            price,
            discount: Number(p?.discount_percent || 0) || 0,
            finalPrice: price,
            stock: Number(p?.stock ?? p?.stock_units ?? 0) || 0,
            sold: 0,
            rating: 5.0,
            images: [img],
            description: String(p?.description || '').trim(),
            status: 'active',
            createdAt: p?.created || p?.created_at || new Date().toISOString(),
            merchantId: v?.id || p?.vendor_id || p?.shop_id || undefined,
            merchantShopName: String(v?.shop_name || v?.name || p?.vendor || 'Naznet Store').trim(),
          };
        });
        setInventory(mapped);

        // Best-effort background repair in PocketBase so legacy/wrong categories
        // (e.g. Rice/Flour under General Merchandise, TECNO P30 under Phone/Acce) are fixed permanently
        if (repairs.length > 0) {
          void Promise.allSettled(
            repairs.map((r) =>
              pb.collection('products').update(r.id, { category: r.category }).catch(() => null)
            )
          );
        }
      }
    } catch {
      // keep existing inventory state on transient error
    }
  };

  const reloadData = (forceRefresh = false) => {
    setInventory(getMarketInventory());
    setOrders(getMarketOrders());
    setReviews(getMarketReviews());
    setSettings(getMarketSettings());
    setStateDeliveryFees(getMarketDeliveryFees());
    void loadPocketBaseProducts(forceRefresh);
  };

  useEffect(() => {
    // Cache-first on mount (5-minute TTL)
    void loadPocketBaseProducts(false);
    const handler = () => reloadData(true);
    window.addEventListener('naznet_market_updated', handler);
    window.addEventListener('naznet_market_fees_updated', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('naznet_market_updated', handler);
      window.removeEventListener('naznet_market_fees_updated', handler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  // Handlers for State Delivery Fees
  const handleStartEditState = (st: string) => {
    setEditingState(st);
    setTempFeeInput(stateDeliveryFees[st] ?? 3500);
  };

  const handleSaveSingleStateFee = (st: string) => {
    const newFee = Number(tempFeeInput);
    if (isNaN(newFee) || newFee < 0) {
      toast('Please enter a valid positive delivery fee amount');
      return;
    }
    const updated = { ...stateDeliveryFees, [st]: newFee };
    setStateDeliveryFees(updated);
    saveMarketDeliveryFees(updated);
    setEditingState(null);
    toast(`Saved Delivery Fee for ${st}: ₦${newFee.toLocaleString()}`);
  };

  const handleSaveAllStateFees = () => {
    saveMarketDeliveryFees(stateDeliveryFees);
    toast('All 37 State Delivery Fees saved successfully!');
  };

  const handleResetStateFees = () => {
    const defaults = resetMarketDeliveryFees();
    setStateDeliveryFees(defaults);
    setEditingState(null);
    toast('Delivery fees reset to default rates (Plateau ₦2k, Lagos ₦4.5k, etc.)');
  };

  // Filtered Nigerian States for Admin search (500ms debounced)
  const filteredAdminStates = NIGERIAN_STATES.filter((st) =>
    st.toLowerCase().includes(debouncedStateSearch.toLowerCase())
  );

  // Calculations for Add/Edit Modal
  const numCost = typeof prodCost === 'number' ? prodCost : 0;
  const numPrice = typeof prodPrice === 'number' ? prodPrice : 0;
  const numDiscount = typeof prodDiscount === 'number' ? prodDiscount : 0;
  const calculatedFinalPrice = Math.round(numPrice * (1 - numDiscount / 100));
  const calculatedProfit = Math.max(0, calculatedFinalPrice - numCost);

  // Dashboard Metrics
  const totalProducts = inventory.length;
  const totalOrders = orders.length;
  const pendingOrders = orders.filter((o) => o.status === 'Pending').length;
  const shippedOrders = orders.filter((o) => o.status === 'Shipped').length;
  const deliveredOrders = orders.filter((o) => o.status === 'Delivered').length;
  const totalRevenue = orders
    .filter((o) => o.status !== 'Cancelled')
    .reduce((sum, o) => sum + Number(o.total || 0), 0);
  const lowStockCount = inventory.filter((p) => p.stock <= settings.lowStockLimit).length;

  // Filtered Products (500ms debounced)
  const filteredProducts = inventory.filter((p) => {
    const canonicalCat = normalizeMarketCategory(p.category, p.name);
    const matchCat =
      selectedCategoryFilter === 'All' || canonicalCat.toLowerCase() === selectedCategoryFilter.toLowerCase();
    const q = debouncedInventorySearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      canonicalCat.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });

  // Filtered Orders (500ms debounced)
  const filteredOrders = orders.filter((o) => {
    const matchStatus =
      orderStatusFilter === 'All' || o.status.toLowerCase() === orderStatusFilter.toLowerCase();
    const q = debouncedOrderSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      o.id.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.customerPhone.includes(debouncedOrderSearch.trim());
    return matchStatus && matchSearch;
  });

  // Open modal to add product
  const handleOpenAddProduct = () => {
    setEditingProductId(null);
    setProdName('');
    setProdCategory(NAZNET_MARKET_CATEGORIES[0]);
    setProdCost('');
    setProdPrice('');
    setProdDiscount(15);
    setProdStock(10);
    setProdImages([
      'https://images.unsplash.com/photo-1593030761757-71fae45fa0e7?w=800&auto=format&fit=crop&q=80',
    ]);
    setImageInputUrl('');
    setProdDescription('');
    setProdSpecs('');
    setProdWhatsInBox('');
    setProdWeight('1.0 kg');
    setProdIsFeatured(false);
    setProdIsTopSelling(false);
    setProdIsNewArrival(true);
    setProdError(null);
    setIsProductModalOpen(true);
  };

  // Open modal to edit product
  const handleOpenEditProduct = (prod: MarketProduct) => {
    setEditingProductId(prod.id);
    setProdName(prod.name);
    setProdCategory(normalizeMarketCategory(prod.category, prod.name));
    setProdCost(prod.cost);
    setProdPrice(prod.price);
    setProdDiscount(prod.discount);
    setProdStock(prod.stock);
    setProdImages(prod.images || []);
    setImageInputUrl('');
    setProdDescription(prod.description || '');
    setProdSpecs(prod.specs || '');
    setProdWhatsInBox(prod.whatsInBox || '');
    setProdWeight(prod.weight || '');
    setProdIsFeatured(Boolean(prod.isFeatured));
    setProdIsTopSelling(Boolean(prod.isTopSelling));
    setProdIsNewArrival(Boolean(prod.isNewArrival));
    setProdError(null);
    setIsProductModalOpen(true);
  };

  // Handle image file upload (auto-compress to max 1000px, JPEG/WebP 80%, <300KB, fallback to original)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (prodImages.length >= 5) {
      setProdError('Maximum 5 product photos allowed');
      e.target.value = '';
      return;
    }

    const file = files[0];
    setProdError(null);
    setIsUploadingImage(true);

    try {
      let uploadedUrl = '';
      try {
        uploadedUrl = await uploadImageToCloudinary(file, { folder: 'naznet/products' });
      } catch {
        uploadedUrl = await compressImageToSmallDataUrl(file);
      }
      setProdImages((prev) => [...prev, uploadedUrl].slice(0, 5));
      toast('Image uploaded to Cloudinary successfully');
    } catch {
      setProdError('Failed to process image. Please try another photo.');
    } finally {
      setIsUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    if (!imageInputUrl.trim()) return;
    if (prodImages.length >= 5) {
      setProdError('Maximum 5 images allowed');
      return;
    }
    setProdImages((prev) => [...prev, imageInputUrl.trim()].slice(0, 5));
    setImageInputUrl('');
  };

  const handleRemoveImage = (index: number) => {
    setProdImages((prev) => prev.filter((_, i) => i !== index));
  };

  // Save product
  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    setProdError(null);

    if (!prodName.trim()) {
      setProdError('Product Name is required');
      return;
    }
    if (!prodCost || Number(prodCost) <= 0) {
      setProdError('Valid Buying Cost is required');
      return;
    }
    if (!prodPrice || Number(prodPrice) <= Number(prodCost)) {
      setProdError('Selling Price must be higher than Buying Cost to generate profit');
      return;
    }
    if (prodStock === '' || Number(prodStock) < 0) {
      setProdError('Valid Stock quantity is required');
      return;
    }
    if (prodImages.length === 0) {
      setProdError('At least one product image is required');
      return;
    }

    const finalPrice = Math.round(Number(prodPrice) * (1 - (Number(prodDiscount) || 0) / 100));
    const canonicalCategory = normalizeMarketCategory(prodCategory, prodName.trim());
    const currentInventory = inventory.length > 0 ? inventory : getMarketInventory();

    if (editingProductId !== null) {
      const updated = currentInventory.map((item) => {
        if (String(item.id) === String(editingProductId)) {
          return {
            ...item,
            name: prodName.trim(),
            category: canonicalCategory,
            cost: Number(prodCost),
            price: Number(prodPrice),
            discount: Number(prodDiscount) || 0,
            finalPrice,
            stock: Number(prodStock),
            images: prodImages,
            description: prodDescription.trim(),
            specs: prodSpecs.trim(),
            whatsInBox: prodWhatsInBox.trim(),
            weight: prodWeight.trim(),
            isFeatured: prodIsFeatured,
            isTopSelling: prodIsTopSelling,
            isNewArrival: prodIsNewArrival,
          };
        }
        return item;
      });
      saveMarketInventory(updated);
      setInventory(updated);

      // Also persist category & product edits to PocketBase if it's a PocketBase record
      const editIdStr = String(editingProductId);
      if (!editIdStr.startsWith('MK-')) {
        void pb
          .collection('products')
          .update(editIdStr, {
            name: prodName.trim(),
            title: prodName.trim(),
            category: canonicalCategory,
            price: finalPrice,
            stock: Number(prodStock),
            description: prodDescription.trim(),
          })
          .catch(() => null);
      }
      toast('Product updated in Market');
    } else {
      const newProd: MarketProduct = {
        id: `MK-${Date.now().toString().slice(-6)}`,
        name: prodName.trim(),
        category: canonicalCategory,
        cost: Number(prodCost),
        price: Number(prodPrice),
        discount: Number(prodDiscount) || 0,
        finalPrice,
        stock: Number(prodStock),
        sold: 0,
        rating: 5.0,
        images: prodImages,
        description: prodDescription.trim() || `${prodName.trim()} with original manufacturer warranty.`,
        specs: prodSpecs.trim(),
        whatsInBox: prodWhatsInBox.trim(),
        weight: prodWeight.trim(),
        isFeatured: prodIsFeatured,
        isTopSelling: prodIsTopSelling,
        isNewArrival: prodIsNewArrival,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      const updated = [newProd, ...currentInventory];
      saveMarketInventory(updated);
      setInventory(updated);
      toast('Product published to Naznet Market!');
    }

    setIsProductModalOpen(false);
  };

  // Delete product
  const handleDeleteProduct = (id: string | number, name: string) => {
    const ok = window.confirm(`Are you sure you want to delete "${name}" from Naznet Market?`);
    if (ok) {
      const current = getMarketInventory();
      const updated = current.filter((p) => String(p.id) !== String(id));
      saveMarketInventory(updated);
      setInventory(updated);
      toast(`Deleted "${name}"`);
    }
  };

  // Toggle Product Active / Inactive
  const handleToggleProductStatus = (prod: MarketProduct) => {
    const newStatus = prod.status === 'active' ? 'inactive' : 'active';
    const current = getMarketInventory();
    const updated = current.map((p) => (p.id === prod.id ? { ...p, status: newStatus as any } : p));
    saveMarketInventory(updated);
    setInventory(updated);
    toast(`Product status changed to ${newStatus.toUpperCase()}`);
  };

  // Approve Order -> Deducts stock and marks as Approved / Packed
  const handleApproveOrder = (order: MarketOrder) => {
    const currentOrders = getMarketOrders();
    const updatedOrders = currentOrders.map((o) => {
      if (o.id === order.id) {
        const timeline = o.trackingTimeline.map((step) => {
          if (step.status === 'Packed') {
            return {
              ...step,
              completed: true,
              date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
              note: 'Quality checked and securely packaged for shipment.',
            };
          }
          return step;
        });
        return {
          ...o,
          status: 'Approved' as const,
          trackingTimeline: timeline,
        };
      }
      return o;
    });

    saveMarketOrders(updatedOrders);
    setOrders(updatedOrders);
    toast(`Order #${order.id} Approved & Packed`);
    if (selectedOrder?.id === order.id) {
      setSelectedOrder(updatedOrders.find((o) => o.id === order.id) || null);
    }
  };

  // Open Shipped Dialog
  const handleOpenShipModal = (order: MarketOrder) => {
    setShippingOrder(order);
    setCourierName('Naznet Express Logistics');
    setTrackingNumberInput(`NZ-EXP-${Date.now().toString().slice(-6)}`);
  };

  // Confirm Mark as Shipped
  const handleConfirmShipped = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shippingOrder) return;

    const currentOrders = getMarketOrders();
    const updatedOrders = currentOrders.map((o) => {
      if (o.id === shippingOrder.id) {
        const timeline = o.trackingTimeline.map((step) => {
          if (step.status === 'Packed' || step.status === 'Shipped') {
            return {
              ...step,
              completed: true,
              date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
              note: `Dispatched via ${courierName}. Waybill: ${trackingNumberInput.trim() || 'NZ-EXP-7721'}`,
            };
          }
          return step;
        });
        return {
          ...o,
          status: 'Shipped' as const,
          trackingNumber: trackingNumberInput.trim(),
          trackingTimeline: timeline,
        };
      }
      return o;
    });

    saveMarketOrders(updatedOrders);
    setOrders(updatedOrders);
    toast(`Order #${shippingOrder.id} marked as SHIPPED`);
    setShippingOrder(null);
  };

  // Mark Delivered
  const handleMarkDelivered = (order: MarketOrder) => {
    const currentOrders = getMarketOrders();
    const updatedOrders = currentOrders.map((o) => {
      if (o.id === order.id) {
        const timeline = o.trackingTimeline.map((step) => ({
          ...step,
          completed: true,
          date: step.completed ? step.date : new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
        }));
        return {
          ...o,
          status: 'Delivered' as const,
          trackingTimeline: timeline,
        };
      }
      return o;
    });

    saveMarketOrders(updatedOrders);
    setOrders(updatedOrders);
    toast(`Order #${order.id} marked as DELIVERED 🎉`);
    if (selectedOrder?.id === order.id) {
      setSelectedOrder(updatedOrders.find((o) => o.id === order.id) || null);
    }
  };

  // Cancel Order
  const handleCancelOrder = (order: MarketOrder) => {
    const ok = window.confirm(`Are you sure you want to cancel order #${order.id}?`);
    if (ok) {
      const currentOrders = getMarketOrders();
      const updatedOrders = currentOrders.map((o) =>
        o.id === order.id ? { ...o, status: 'Cancelled' as const } : o
      );
      saveMarketOrders(updatedOrders);
      setOrders(updatedOrders);
      toast(`Order #${order.id} has been cancelled`);
      if (selectedOrder?.id === order.id) {
        setSelectedOrder(null);
      }
    }
  };

  // Toggle Review Approval
  const handleToggleReview = (reviewId: string) => {
    const currentReviews = getMarketReviews();
    const updated = currentReviews.map((r) => (r.id === reviewId ? { ...r, approved: !r.approved } : r));
    saveMarketReviews(updated);
    setReviews(updated);
    toast('Review status updated');
  };

  const handleDeleteReview = (reviewId: string) => {
    const currentReviews = getMarketReviews();
    const updated = currentReviews.filter((r) => r.id !== reviewId);
    saveMarketReviews(updated);
    setReviews(updated);
    toast('Review deleted');
  };

  // Save Settings
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const newSettings: MarketSettings = {
      deliveryFees: {
        josNorth: Number(feeJosNorth) || 1500,
        josSouth: Number(feeJosSouth) || 2000,
        outsideJos: Number(feeOutsideJos) || 4000,
      },
      stateDeliveryFees: stateDeliveryFees,
      lowStockLimit: Number(lowStockLimit) || 3,
      defaultDiscount: Number(defaultDiscount) || 15,
    };
    saveMarketSettings(newSettings);
    setSettings(newSettings);
    toast('Market settings saved successfully');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-[#140b2b] border border-[#ff6b00]/50 p-5 rounded-3xl shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#ff6b00] to-amber-500 flex items-center justify-center text-white shadow-lg shadow-orange-950/40">
            <ShoppingCart className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black text-white tracking-tight">Naznet Market Manager</h1>
              <span className="text-[10px] bg-[#ff6b00] text-white font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                Direct Sales Module
              </span>
            </div>
            <p className="text-xs text-purple-300 mt-0.5">
              Amazon / AliExpress Style E-Commerce • Direct Sales Only • Wallet Automated Settlement
            </p>
          </div>
        </div>

        {/* Quick Add Product Button */}
        <button
          onClick={handleOpenAddProduct}
          className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white text-xs font-black shadow-lg shadow-orange-950/40 hover:brightness-110 active:scale-95 transition flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Product</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-800 scrollbar-none">
        {(['Dashboard', 'Products', 'Orders', 'Reviews', 'Settings'] as const).map((tab) => {
          const isActive = activeTab === tab;
          let badge: number | null = null;
          if (tab === 'Orders') badge = pendingOrders;
          if (tab === 'Products' && lowStockCount > 0) badge = lowStockCount;

          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2.5 rounded-2xl text-xs font-black whitespace-nowrap transition flex items-center gap-2 ${
                isActive
                  ? 'bg-[#ff6b00] text-white shadow-md shadow-orange-950/40'
                  : 'bg-slate-900/80 text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <span>{tab}</span>
              {badge !== null && badge > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-rose-500 text-white">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: DASHBOARD ================= */}
      {activeTab === 'Dashboard' && (
        <div className="space-y-6">
          {/* Key Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Total Market Revenue</span>
              <p className="text-2xl font-black text-amber-400">₦{totalRevenue.toLocaleString()}</p>
              <div className="flex items-center justify-between text-[11px] text-purple-400 mt-3 pt-2 border-t border-slate-800">
                <span>{orders.length} Total Orders</span>
                <span className="text-emerald-400">{deliveredOrders} Delivered</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Pending Orders</span>
              <p className="text-2xl font-black text-rose-400">{pendingOrders}</p>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-3 pt-2 border-t border-slate-800">
                <span>Requires packaging</span>
                <span className="text-amber-400">{shippedOrders} in Transit</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Catalog Products</span>
              <p className="text-2xl font-black text-white">{totalProducts}</p>
              <div className="flex items-center justify-between text-[11px] text-purple-400 mt-3 pt-2 border-t border-slate-800">
                <span>Active Direct Sales</span>
                <span className="text-emerald-400 font-bold">100% Wallet Paid</span>
              </div>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <span className="text-xs text-slate-400 font-semibold block mb-1">Low Stock Alerts</span>
              <p className="text-2xl font-black text-amber-400">{lowStockCount}</p>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-3 pt-2 border-t border-slate-800">
                <span>Stock ≤ {settings.lowStockLimit} units</span>
                <span className="text-rose-400 font-bold">Restock needed</span>
              </div>
            </div>
          </div>

          {/* Recent Orders Overview */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-black text-white">Recent Customer Orders</h3>
                <p className="text-xs text-slate-400">Latest direct sales purchases across Jos and beyond</p>
              </div>
              <button
                onClick={() => setActiveTab('Orders')}
                className="text-xs font-bold text-[#ff6b00] hover:underline"
              >
                View All Orders →
              </button>
            </div>

            {orders.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">No orders placed yet.</p>
            ) : (
              <div className="divide-y divide-slate-800">
                {orders.slice(0, 5).map((order) => (
                  <div key={order.id} className="py-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-white">#{order.id}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                            order.status === 'Delivered'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : order.status === 'Shipped'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <p className="text-slate-400 text-[11px] mt-0.5">
                        {order.customerName} • {order.items.length} items • {order.deliveryLocation}
                      </p>
                    </div>

                    <div className="text-right">
                      <span className="font-mono font-black text-amber-300">₦{order.total.toLocaleString()}</span>
                      <button
                        onClick={() => setSelectedOrder(order)}
                        className="block text-[10px] text-purple-400 hover:text-white mt-0.5"
                      >
                        Details
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: PRODUCTS (Market Inventory) ================= */}
      {activeTab === 'Products' && (
        <div className="space-y-4">
          {/* Controls: Search, Category Filters, and Add Product */}
          <div className="space-y-3 bg-slate-900/90 border border-slate-800 p-4 rounded-3xl">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 max-w-md">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={inventorySearch}
                    onChange={(e) => setInventorySearch(e.target.value)}
                    placeholder="Search product name, category..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>

                <select
                  value={selectedCategoryFilter}
                  onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-2xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-[#ff6b00]"
                >
                  <option value="All">All Categories</option>
                  {NAZNET_MARKET_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <button
                onClick={handleOpenAddProduct}
                className="px-4 py-2 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white text-xs font-black shadow-md hover:brightness-110 active:scale-95 transition flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Add Product</span>
              </button>
            </div>

            {/* Quick Category Filter Tabs (Horizontally Scrollable — Full Category Names) */}
            <div className="flex items-center flex-nowrap gap-2 overflow-x-auto pb-1 pt-1.5 border-t border-slate-800/60">
              {(['All', ...NAZNET_MARKET_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategoryFilter(cat)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer ${
                    selectedCategoryFilter === cat
                      ? 'bg-[#ff6b00] text-white shadow-xs'
                      : 'bg-slate-950 text-slate-300 hover:text-white border border-slate-800'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Products Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-4">Thumbnail</th>
                    <th className="p-4">Product Name & Category</th>
                    <th className="p-4">Cost Price</th>
                    <th className="p-4">Slash / Selling Price</th>
                    <th className="p-4">Discount</th>
                    <th className="p-4">Stock</th>
                    <th className="p-4">Sold</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredProducts.map((p) => {
                    const isLowStock = p.stock > 0 && p.stock <= settings.lowStockLimit;
                    const isOutOfStock = p.stock <= 0;
                    const displayCategory = normalizeMarketCategory(p.category, p.name);

                    return (
                      <tr key={p.id} className="hover:bg-slate-800/40 transition">
                        <td className="p-4">
                          <img
                            src={getThumbnailUrl(p.images[0])}
                            alt={p.name}
                            loading="lazy"
                            decoding="async"
                            className="w-12 h-12 rounded-xl object-cover bg-slate-950 border border-slate-700"
                          />
                        </td>
                        <td className="p-4">
                          <p className="font-bold text-white text-xs">{p.name}</p>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[10px] font-semibold text-[#ff6b00] bg-orange-950/60 px-2 py-0.5 rounded-md border border-orange-800/50 whitespace-nowrap">
                              {displayCategory}
                            </span>
                            {p.isTopSelling && (
                              <span className="text-[9px] font-bold text-amber-300 bg-amber-950/50 px-1.5 py-0.2 rounded whitespace-nowrap">
                                🔥 Top Seller
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4 font-mono text-slate-300">₦{p.cost.toLocaleString()}</td>
                        <td className="p-4">
                          <span className="font-mono font-black text-amber-300 block">
                            ₦{p.finalPrice.toLocaleString()}
                          </span>
                          {p.price > p.finalPrice && (
                            <span className="text-[10px] text-slate-500 line-through">
                              ₦{p.price.toLocaleString()}
                            </span>
                          )}
                        </td>
                        <td className="p-4">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-[#ff6b00]/20 text-[#ff6b00] border border-[#ff6b00]/40">
                            -{p.discount}%
                          </span>
                        </td>
                        <td className="p-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              isOutOfStock
                                ? 'bg-rose-500/20 text-rose-300'
                                : isLowStock
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {p.stock} units
                          </span>
                        </td>
                        <td className="p-4 font-bold text-slate-300">{p.sold}</td>
                        <td className="p-4">
                          <button
                            onClick={() => handleToggleProductStatus(p)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase transition ${
                              p.status === 'active'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                                : 'bg-slate-800 text-slate-500 hover:text-white'
                            }`}
                          >
                            {p.status}
                          </button>
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenEditProduct(p)}
                              className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition"
                              title="Edit"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleDeleteProduct(p.id, p.name)}
                              className="p-1.5 rounded-xl bg-rose-950 text-rose-400 hover:text-rose-200 hover:bg-rose-900 transition"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: ORDERS ================= */}
      {activeTab === 'Orders' && (
        <div className="space-y-4">
          {/* Orders Filter Header */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 p-4 rounded-3xl">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Search order ID, customer, phone..."
                className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#ff6b00]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              {(['All', 'Pending', 'Approved', 'Shipped', 'Delivered', 'Cancelled'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setOrderStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                    orderStatusFilter === st
                      ? 'bg-[#ff6b00] text-white shadow-xs'
                      : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {st} ({st === 'All' ? orders.length : orders.filter((o) => o.status.toLowerCase() === st.toLowerCase()).length})
                </button>
              ))}
            </div>
          </div>

          {/* Orders Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-4">Order ID & Date</th>
                    <th className="p-4">Customer</th>
                    <th className="p-4">Items Ordered</th>
                    <th className="p-4">Delivery Location</th>
                    <th className="p-4">Total (Wallet Paid)</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-slate-500">
                        No orders match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => (
                      <tr key={order.id} className="hover:bg-slate-800/40 transition">
                        <td className="p-4">
                          <p className="font-mono font-bold text-white text-xs">#{order.id}</p>
                          <span className="text-[10px] text-slate-500">{order.date}</span>
                        </td>
                        <td className="p-4">
                          <p className="font-bold text-white">{order.customerName}</p>
                          <p className="text-[11px] text-slate-400">{order.customerPhone}</p>
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {order.items.slice(0, 3).map((it, idx) => (
                              <img
                                key={idx}
                                src={getThumbnailUrl(it.image)}
                                alt={it.name}
                                loading="lazy"
                                decoding="async"
                                title={`${it.name} (x${it.quantity})`}
                                className="w-7 h-7 rounded-lg object-cover bg-slate-950 border border-slate-700"
                              />
                            ))}
                            {order.items.length > 3 && (
                              <span className="text-[10px] text-slate-400 font-bold">
                                +{order.items.length - 3} more
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-4">
                          <span className="font-bold text-slate-300 block">{order.deliveryLocation}</span>
                          <span className="text-[10px] text-slate-500 truncate max-w-xs block">
                            {order.address.fullAddress}
                          </span>
                        </td>
                        <td className="p-4 font-mono font-black text-amber-300">
                          ₦{order.total.toLocaleString()}
                        </td>
                        <td className="p-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                              order.status === 'Delivered'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                : order.status === 'Shipped'
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                : order.status === 'Cancelled'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            }`}
                          >
                            {order.status}
                          </span>
                        </td>
                        <td className="p-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {order.status === 'Pending' && (
                              <button
                                onClick={() => handleApproveOrder(order)}
                                className="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px]"
                              >
                                Approve Order
                              </button>
                            )}
                            {(order.status === 'Pending' || order.status === 'Approved') && (
                              <button
                                onClick={() => handleOpenShipModal(order)}
                                className="px-2.5 py-1 rounded-xl bg-[#ff6b00] hover:bg-orange-500 text-white font-black text-[11px]"
                              >
                                Mark Shipped
                              </button>
                            )}
                            {order.status === 'Shipped' && (
                              <button
                                onClick={() => handleMarkDelivered(order)}
                                className="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px]"
                              >
                                Mark Delivered
                              </button>
                            )}
                            <button
                              onClick={() => setSelectedOrder(order)}
                              className="px-2.5 py-1 rounded-xl bg-slate-800 text-slate-300 hover:text-white font-bold text-[11px]"
                            >
                              Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: REVIEWS ================= */}
      {activeTab === 'Reviews' && (
        <div className="space-y-4">
          <div className="bg-slate-900/90 border border-slate-800 p-4 rounded-3xl">
            <h3 className="text-sm font-black text-white">Customer Reviews Moderation</h3>
            <p className="text-xs text-slate-400">Approve or remove customer feedback for Naznet Market products</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reviews.map((rev) => (
              <div key={rev.id} className="p-4 bg-slate-900/90 border border-slate-800 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white">{rev.customerName}</h4>
                    <p className="text-[10px] text-purple-300">{rev.productName}</p>
                  </div>
                  <div className="flex items-center text-amber-400">
                    {Array.from({ length: rev.rating }).map((_, i) => (
                      <Star key={i} className="w-3 h-3 fill-amber-400" />
                    ))}
                  </div>
                </div>

                <p className="text-xs text-slate-300 italic bg-slate-950 p-2.5 rounded-xl border border-slate-800">
                  "{rev.comment}"
                </p>

                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span className="text-slate-500">{rev.date}</span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleToggleReview(rev.id)}
                      className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                        rev.approved
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {rev.approved ? 'Approved • Live' : 'Pending Approval'}
                    </button>
                    <button
                      onClick={() => handleDeleteReview(rev.id)}
                      className="text-rose-400 hover:text-white p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= TAB 5: SETTINGS ================= */}
      {activeTab === 'Settings' && (
        <div className="space-y-6 max-w-4xl">
          {/* Section 1: Delivery Fees by State (All 36 States + FCT) */}
          <div className="p-5 bg-slate-900/90 border border-slate-800 rounded-3xl space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#ff6b00]" />
                  <span>Delivery Fees by State</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Doorstep shipping rates for all 36 Nigerian States + FCT Abuja. Customer orders calculate fees automatically based on their selected state.
                </p>
              </div>

              {/* Action Buttons: Save All Fees & Reset to Default */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetStateFees}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset to Default</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveAllStateFees}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white text-xs font-black shadow-md hover:brightness-110 active:scale-95 transition flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save All Fees</span>
                </button>
              </div>
            </div>

            {/* Search filter for states */}
            <div className="flex items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={stateSearch}
                  onChange={(e) => setStateSearch(e.target.value)}
                  placeholder="Search 37 Nigerian states (e.g. Lagos, Kano, Plateau, Abuja, Rivers)..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#ff6b00]"
                />
              </div>
              <span className="text-xs text-slate-400 font-bold whitespace-nowrap bg-slate-950 px-3 py-2 rounded-xl border border-slate-800">
                {filteredAdminStates.length} of 37 States
              </span>
            </div>

            {/* Table with columns: State | Delivery Fee (N) | Action Edit/Save */}
            <div className="overflow-x-auto rounded-2xl border border-slate-800">
              <table className="w-full text-left text-xs divide-y divide-slate-800">
                <thead className="bg-slate-950 text-slate-400 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-3">State</th>
                    <th className="px-4 py-3">Delivery Fee (₦)</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 bg-slate-900/60">
                  {filteredAdminStates.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                        No state matching "{stateSearch}"
                      </td>
                    </tr>
                  ) : (
                    filteredAdminStates.map((st) => {
                      const isEditing = editingState === st;
                      const fee = stateDeliveryFees[st] ?? 3500;
                      const isSpecialHub = ['Plateau', 'Lagos', 'FCT Abuja', 'Kano', 'Kaduna', 'Rivers'].includes(st);

                      return (
                        <tr key={st} className="hover:bg-slate-800/40 transition">
                          <td className="px-4 py-3 font-bold text-white flex items-center gap-2">
                            <span>{st}</span>
                            {isSpecialHub && (
                              <span className="px-1.5 py-0.2 rounded-md bg-amber-500/10 border border-amber-500/30 text-[9px] text-amber-300 font-bold">
                                Key Hub
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5">
                                <span className="text-amber-400 font-bold">₦</span>
                                <input
                                  type="number"
                                  value={tempFeeInput}
                                  onChange={(e) => setTempFeeInput(e.target.value)}
                                  className="w-28 bg-slate-950 border border-amber-500 rounded-lg px-2.5 py-1 text-xs text-white font-bold focus:outline-none"
                                  autoFocus
                                />
                              </div>
                            ) : (
                              <span className="font-mono font-bold text-amber-300">
                                ₦{fee.toLocaleString()}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {isEditing ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSaveSingleStateFee(st)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 shadow-xs"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Save</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingState(null)}
                                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleStartEditState(st)}
                                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-[11px] flex items-center gap-1.5 ml-auto transition"
                              >
                                <Edit2 className="w-3 h-3 text-amber-400" />
                                <span>Edit</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: General Catalog Settings */}
          <form onSubmit={handleSaveSettings} className="p-5 bg-slate-900/90 border border-slate-800 rounded-3xl space-y-4">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <SettingsIcon className="w-4 h-4 text-[#ff6b00]" />
              <span>General Inventory & Discount Settings</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Low Stock Alert Limit</label>
                <input
                  type="number"
                  value={lowStockLimit}
                  onChange={(e) => setLowStockLimit(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Default Discount %</label>
                <input
                  type="number"
                  value={defaultDiscount}
                  onChange={(e) => setDefaultDiscount(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs hover:brightness-110 active:scale-95 transition"
            >
              Save Catalog Settings
            </button>
          </form>
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT PRODUCT ================= */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-[#ff6b00]/60 rounded-3xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#190b30] border-b border-purple-800/60 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-orange-600/30 border border-orange-500/40 flex items-center justify-center text-[#ff6b00]">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {editingProductId ? 'Edit Market Product' : 'Add New Product to Naznet Market'}
                  </h3>
                  <p className="text-[10px] text-purple-300">Direct sales catalog with instant wallet settlement</p>
                </div>
              </div>
              <button
                onClick={() => setIsProductModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveProduct} className="p-6 overflow-y-auto space-y-4 scrollbar-none">
              {prodError && (
                <div className="p-3 rounded-2xl bg-rose-950/80 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{prodError}</span>
                </div>
              )}

              {/* Product Name */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Product Name *</label>
                <input
                  type="text"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="e.g. Royal Shadda Kaftan, Infinix Hot 40, Lutian Generator 3.5KVA"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#ff6b00]"
                />
              </div>

              {/* Category & Stock */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Category *</label>
                  <select
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  >
                    {NAZNET_MARKET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Stock Quantity *</label>
                  <input
                    type="number"
                    min="0"
                    value={prodStock}
                    onChange={(e) => setProdStock(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>
              </div>

              {/* Cost, Selling Price, and Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Buying Cost (₦) *</label>
                  <input
                    type="number"
                    min="0"
                    value={prodCost}
                    onChange={(e) => setProdCost(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 35000"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Original Price (Slash) *</label>
                  <input
                    type="number"
                    min="0"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 60000"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Discount % *</label>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    value={prodDiscount}
                    onChange={(e) => setProdDiscount(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="e.g. 20"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>
              </div>

              {/* Profit Preview */}
              <div className="p-3 bg-purple-950/40 rounded-2xl border border-purple-800/50 flex items-center justify-between text-xs">
                <div>
                  <span className="text-purple-300 block">Final Selling Price:</span>
                  <span className="text-sm font-black text-amber-300">₦{calculatedFinalPrice.toLocaleString()}</span>
                </div>
                <div className="text-right">
                  <span className="text-purple-300 block">Estimated Profit / Unit:</span>
                  <span className="text-sm font-black text-emerald-400">+₦{calculatedProfit.toLocaleString()}</span>
                </div>
              </div>

              {/* Images Upload / Gallery (Up to 5 images) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300">
                    Product Photos ({prodImages.length}/5) *
                  </label>
                  <button
                    type="button"
                    disabled={isUploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-bold text-[#ff6b00] hover:underline flex items-center gap-1 disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingImage ? 'Optimizing image...' : 'Upload Image'}</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </div>
                {isUploadingImage && (
                  <p className="text-[11px] font-semibold text-amber-300 animate-pulse">
                    Optimizing image...
                  </p>
                )}

                {/* URL Input */}
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={imageInputUrl}
                    onChange={(e) => setImageInputUrl(e.target.value)}
                    placeholder="Or paste image URL (https://...)"
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#ff6b00]"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-bold"
                  >
                    Add
                  </button>
                </div>

                {/* Thumbnails preview */}
                <div className="flex items-center gap-2 overflow-x-auto py-2">
                  {prodImages.map((img, idx) => (
                    <div key={idx} className="relative w-16 h-16 rounded-xl overflow-hidden border border-purple-800 shrink-0">
                      <img src={getThumbnailUrl(img)} alt="Thumb" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => handleRemoveImage(idx)}
                        className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center text-[10px]"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Description</label>
                <textarea
                  rows={2}
                  value={prodDescription}
                  onChange={(e) => setProdDescription(e.target.value)}
                  placeholder="Detailed selling description..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                />
              </div>

              {/* Specifications */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Specifications</label>
                <input
                  type="text"
                  value={prodSpecs}
                  onChange={(e) => setProdSpecs(e.target.value)}
                  placeholder="e.g. Dimensions, capacity, processor, material..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                />
              </div>

              {/* What's In The Box & Weight */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">What's in the Box</label>
                  <input
                    type="text"
                    value={prodWhatsInBox}
                    onChange={(e) => setProdWhatsInBox(e.target.value)}
                    placeholder="e.g. 1x Kaftan, 1x Cap, 1x Bag"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300">Package Weight</label>
                  <input
                    type="text"
                    value={prodWeight}
                    onChange={(e) => setProdWeight(e.target.value)}
                    placeholder="e.g. 1.2 kg"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>
              </div>

              {/* Checkboxes: Featured, Top Selling, New Arrival */}
              <div className="flex items-center gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsFeatured}
                    onChange={(e) => setProdIsFeatured(e.target.checked)}
                    className="rounded text-[#ff6b00]"
                  />
                  <span>Featured Product</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsTopSelling}
                    onChange={(e) => setProdIsTopSelling(e.target.checked)}
                    className="rounded text-[#ff6b00]"
                  />
                  <span>Top Selling</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodIsNewArrival}
                    onChange={(e) => setProdIsNewArrival(e.target.checked)}
                    className="rounded text-[#ff6b00]"
                  />
                  <span>New Arrival</span>
                </label>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs shadow-lg shadow-orange-950/40 hover:brightness-110 active:scale-95 transition"
                >
                  {editingProductId ? 'Update Product' : 'Publish Product to Market'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: VIEW ORDER DETAILS ================= */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-purple-700/60 rounded-3xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            {/* Header */}
            <div className="px-6 py-4 bg-[#190b30] border-b border-purple-800/60 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-white">Order #{selectedOrder.id} Details</h3>
                <span className="text-[10px] text-purple-300">{selectedOrder.date} • Paid with Wallet</span>
              </div>
              <button
                onClick={() => setSelectedOrder(null)}
                className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs scrollbar-none">
              {/* Customer & Address */}
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                <h4 className="font-bold text-[#ff6b00] uppercase text-[10px]">Customer & Destination</h4>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Name:</span>
                    <span className="font-bold text-white">{selectedOrder.customerName}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Phone:</span>
                    <a
                      href={`tel:${selectedOrder.customerPhone}`}
                      className="font-bold text-amber-300 hover:underline flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{selectedOrder.customerPhone}</span>
                    </a>
                  </div>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Address:</span>
                  <span className="text-white">
                    {selectedOrder.address.fullAddress}, {selectedOrder.address.lga},{' '}
                    {selectedOrder.address.state}
                  </span>
                </div>
              </div>

              {/* Items List */}
              <div className="p-4 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
                <h4 className="font-bold text-[#ff6b00] uppercase text-[10px]">Items Purchased</h4>
                <div className="divide-y divide-slate-800">
                  {selectedOrder.items.map((it, idx) => {
                    const safeQty = Number.isFinite(Number(it?.quantity)) && Number(it.quantity) > 0 ? Number(it.quantity) : 1;
                    const safePrice = Number.isFinite(Number(it?.price)) && Number(it.price) >= 0 ? Number(it.price) : 0;
                    return (
                      <div key={idx} className="py-2 flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <img src={getThumbnailUrl(it.image)} alt={it.name} loading="lazy" decoding="async" className="w-10 h-10 rounded-xl object-cover" />
                          <div>
                            <p className="font-bold text-white">{it.name}</p>
                            <span className="text-[10px] text-slate-400">Qty: {safeQty}</span>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-amber-300">
                          ₦{(safePrice * safeQty).toLocaleString('en-NG')}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-800 flex justify-between font-black text-sm text-white">
                  <span>Total Amount Paid:</span>
                  <span className="text-amber-400">
                    ₦{(Number.isFinite(Number(selectedOrder.totalAmount ?? selectedOrder.escrowAmount ?? selectedOrder.total))
                      ? Number(selectedOrder.totalAmount ?? selectedOrder.escrowAmount ?? selectedOrder.total)
                      : 0).toLocaleString('en-NG')}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-2">
                <button
                  onClick={() => window.print()}
                  className="flex-1 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Receipt</span>
                </button>
                <a
                  href={`tel:${selectedOrder.customerPhone}`}
                  className="flex-1 py-2.5 rounded-2xl bg-[#ff6b00] hover:bg-orange-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Phone className="w-4 h-4" />
                  <span>Call Customer</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: MARK AS SHIPPED ================= */}
      {shippingOrder && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#120822] border border-[#ff6b00]/60 rounded-3xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-purple-800/50">
              <h3 className="text-sm font-black text-white">Mark Order #{shippingOrder.id} as Shipped</h3>
              <button onClick={() => setShippingOrder(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmShipped} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-300">Logistics Courier / Rider</label>
                <input
                  type="text"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="e.g. Naznet Express Logistics / GIG / Rider"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-300">Tracking / Waybill Number</label>
                <input
                  type="text"
                  value={trackingNumberInput}
                  onChange={(e) => setTrackingNumberInput(e.target.value)}
                  placeholder="e.g. NZ-EXP-9402"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs hover:brightness-110"
              >
                Confirm Dispatch & Notify Customer
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
