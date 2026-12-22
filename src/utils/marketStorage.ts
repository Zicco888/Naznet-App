import { deductBalance, getCurrentNaznetUser, NaznetUserV3, creditUserBalance, updateUserBalance, getUsersV3, saveUsersV3, setCurrentUserV3 } from './userStorage';
import { saveTransaction } from './transactionStorage';
import { pbDb as supabase } from '../lib/pocketbaseClient';
import {
  insertOrderSchemaAdaptive,
  isValidUuid,
  safeAmount,
  safeQuantity,
} from '../lib/ordersEscrow';
import type { DeliveryStage, OrderTransportMetadata } from '../lib/naznetTransport';
import { NaznetMarketCategory, normalizeMarketCategory } from '../data/productCategories';

export interface MarketProduct {
  id: string | number;
  name: string;
  category: NaznetMarketCategory | string;
  cost: number;
  price: number; // Original slash price e.g. 60,000
  discount: number; // Discount percentage e.g. 25 (%)
  finalPrice: number; // Actual selling price e.g. 45,000
  stock: number; // Buyer-facing available_stock (= max(0, physicalStock - reservedStock))
  physicalStock?: number; // Total physical stock in DB
  reservedStock?: number; // Stock reserved by pending/paid escrow orders
  outOfStock?: boolean; // Explicit out_of_stock / is_out_of_stock flag from PocketBase
  sold: number;
  rating: number; // e.g. 4.6
  images: string[];
  description: string;
  specs?: string;
  whatsInBox?: string;
  weight?: string;
  deliveryFee?: number;
  isFeatured?: boolean;
  isTopSelling?: boolean;
  isNewArrival?: boolean;
  status: 'active' | 'inactive';
  createdAt: string;

  // Multi-vendor Escrow extensions
  merchantId?: string;
  sellerOwnerId?: string;
  merchantShopName?: string;
  merchantLocation?: string;
  merchantPhone?: string;
  businessCategory?: 'Market Shop' | 'Company' | 'Factory' | 'Farm';
  cacRcNumber?: string;
  shopLogoUrl?: string | null;
  shopOwnerName?: string;
  shopOwnerPhotoUrl?: string | null;
  shopCacCertificateUrl?: string | null;
  shopCacVerified?: boolean;
  vendorVerified?: boolean;
  shopStallNumber?: string;
  shopState?: string;
  shopCreatedAt?: string;
  shopIsOpen?: boolean;
  pickupAddress?: string;
  pickupNote?: string;
  variations?: string[]; // e.g. ['Black', 'Blue', 'Gold'] or ['M', 'L', 'XL']

  // Upgraded Product Fields
  subCategory?: string;
  brand?: string;
  condition?: 'New' | 'Fairly Used' | 'Used' | string;
  size?: string;
  color?: string;
  oldPrice?: number;
  deliveryType?: string;
  negotiable?: boolean;
  warranty?: string;
  returnPolicy?: string;
  tags?: string;
  unlimitedStock?: boolean;
  isService?: boolean;
  locationState?: string;
  locationMarket?: string;
  sellingLocation?: string;
  productType?: string;
  bagWeight?: string;
  jerrycanSize?: string;
}

export interface MarketCartItem {
  productId: string | number;
  name: string;
  price: number;
  image: string;
  quantity: number;
  category: string;
  stock: number;
  userId?: string | number;

  // Multi-vendor Cart info
  merchantId?: string;
  sellerOwnerId?: string;
  merchantShopName?: string;
  merchantLocation?: string;
  locationState?: string;
  sellingLocation?: string;
  pickupAddress?: string;
  selectedVariation?: string;
  productType?: string;
  bagWeight?: string;
  jerrycanSize?: string;
}

export interface MarketOrderItem {
  productId: string | number;
  name: string;
  price: number;
  quantity: number;
  image: string;
  category?: string;
  variation?: string;
  merchantId?: string;
  merchantShopName?: string;
}

export interface MarketOrderAddress {
  fullName: string;
  phone: string;
  state: string;
  lga: string;
  areaStreet?: string;
  houseNumber?: string;
  fullAddress: string;
  landmark?: string;
}

export interface TrackingStep {
  status: 'Ordered' | 'Packed' | 'Shipped' | 'Out for Delivery' | 'Delivered';
  date: string;
  note: string;
  completed: boolean;
}

export interface MarketOrder {
  id: string; // e.g. NM-104928
  dbOrderId?: string;
  buyerId?: string;
  sellerId?: string;
  userId?: string;
  shopId?: string;
  customerId?: string | number;
  customerUserId?: string;
  customerName: string;
  customerPhone: string;
  items: MarketOrderItem[];
  quantity?: number;
  unitPrice?: number;
  totalAmount?: number;
  escrowAmount?: number;
  subtotal: number;
  deliveryFee: number;
  buyerFee?: number;
  sellerFee?: number;
  naznetEarnings?: number;
  total: number;
  deliveryLocation: string; // State or LGA
  address: MarketOrderAddress;
  status: 'Pending' | 'Approved' | 'Shipped' | 'Delivered' | 'Cancelled';
  paymentMethod: 'wallet';
  trackingNumber?: string;
  trackingTimeline: TrackingStep[];
  date: string;
  createdAt: string;
  notes?: string;

  // Multi-Vendor Escrow & Secret Key Fields
  merchantId?: string;
  merchantShopName?: string;
  merchantPhone?: string;
  merchantLocation?: string;
  merchantPickupAddress?: string;
  merchantPickupNote?: string;
  deliveryOption?: 'delivery' | 'pickup' | 'naznet_delivery' | 'shop_rider';
  riderInfo?: {
    id?: string;
    name?: string;
    phone?: string;
    vehicleType?: string;
    plateNumber?: string;
  } | null;
  deliveryStatus?: DeliveryStage;
  transport?: OrderTransportMetadata | null;
  transportFee?: number;
  secretKey?: string; // 6-digit secret code, e.g. "842913"
  secretKeyEnteredByMerchant?: string;
  escrowStatus?: 'pending_delivery' | 'completed' | 'disputed' | 'cancelled';
  disputeReason?: string;
  disputeDate?: string;
  fundsReleased?: boolean;
  completedAt?: string;
  keyViewLogs?: { viewedAt: string; viewerName: string; viewerId: string }[];
}

export interface MarketReview {
  id: string;
  productId: string | number;
  productName: string;
  customerName: string;
  rating: number;
  comment: string;
  date: string;
  approved: boolean;
}

// ==========================================
// MULTI-VENDOR MERCHANT & ESCROW INTERFACES
// ==========================================

export interface MerchantRequest {
  id: string; // e.g. "REQ-1029"
  shopName: string;
  slug: string; // e.g. "AishaPhones"
  ownerName: string;
  phone: string; // must be Naznet user phone
  businessType: string; // e.g. "Phone Accessories"
  location: string; // e.g. "Wuse Market Abuja, Shop No 12"
  cac?: string;
  kycNumber?: string; // NIN/BVN
  shopPhoto: string;
  logoUrl?: string;
  ownerPhotoUrl?: string;
  cacCertificateUrl?: string;
  cacVerified?: boolean;
  stallNumber?: string;
  marketName?: string;
  state?: string;
  sellingLocation?: string;
  status: 'pending' | 'approved' | 'rejected';
  rejectionReason?: string;
  referredBy?: string; // e.g. "AdminName"
  createdAt: string;
  approvedAt?: string;
}

export interface Merchant {
  id: string; // e.g. "merch_1"
  shopName: string;
  slug: string; // e.g. "AishaPhones"
  ownerId: string; // Naznet phone or user account
  ownerName: string;
  phone: string;
  businessType: string;
  location: string; // e.g. "Wuse Market Abuja, Shop No 12"
  cac?: string;
  kycNumber?: string;
  shopPhoto: string;
  logoUrl?: string;
  ownerPhotoUrl?: string;
  cacCertificateUrl?: string;
  cacVerified?: boolean;
  stallNumber?: string;
  marketName?: string;
  state?: string;
  sellingLocation?: string;
  rating: number; // e.g. 4.9
  totalSales: number;
  completedOrdersCount: number;
  deliveryFeeAbuja: number; // default 1000
  deliveryFeeInterstate: number; // default 3000
  pickupAddress: string; // e.g. "Wuse Market Block B Shop 4, Abuja"
  pickupNote: string; // e.g. "Open 8am - 6pm Mon-Sat. Call on arrival."
  pendingBalance: number; // Escrow funds waiting for customer secret key release
  availableBalance: number; // Released funds ready for bank withdrawal
  status: 'active' | 'blocked' | 'pending';
  isOpen?: boolean;
  closedAt?: string | null;
  closedReason?: string | null;
  createdAt: string;
}

export const NIGERIAN_STATES = [
  'Abia',
  'Adamawa',
  'Akwa Ibom',
  'Anambra',
  'Bauchi',
  'Bayelsa',
  'Benue',
  'Borno',
  'Cross River',
  'Delta',
  'Ebonyi',
  'Edo',
  'Ekiti',
  'Enugu',
  'FCT Abuja',
  'Gombe',
  'Imo',
  'Jigawa',
  'Kaduna',
  'Kano',
  'Katsina',
  'Kebbi',
  'Kogi',
  'Kwara',
  'Lagos',
  'Nasarawa',
  'Niger',
  'Ogun',
  'Ondo',
  'Osun',
  'Oyo',
  'Plateau',
  'Rivers',
  'Sokoto',
  'Taraba',
  'Yobe',
  'Zamfara',
] as const;

export type NigerianState = (typeof NIGERIAN_STATES)[number];

export const INITIAL_STATE_DELIVERY_FEES: Record<string, number> = {
  Plateau: 2000,
  'FCT Abuja': 3500,
  Lagos: 4500,
  Kano: 3000,
  Kaduna: 2500,
  Rivers: 4000,
};

// Populate default N3,500 for all remaining states
NIGERIAN_STATES.forEach((state) => {
  if (INITIAL_STATE_DELIVERY_FEES[state] === undefined) {
    INITIAL_STATE_DELIVERY_FEES[state] = 3500;
  }
});

export interface MarketSettings {
  deliveryFees?: {
    josNorth: number; // 1500
    josSouth: number; // 2000
    outsideJos: number; // 4000
  };
  stateDeliveryFees?: Record<string, number>;
  lowStockLimit: number;
  defaultDiscount: number;
}

export const DEFAULT_MARKET_SETTINGS: MarketSettings = {
  deliveryFees: {
    josNorth: 1500,
    josSouth: 2000,
    outsideJos: 4000,
  },
  stateDeliveryFees: { ...INITIAL_STATE_DELIVERY_FEES },
  lowStockLimit: 3,
  defaultDiscount: 15,
};

// ==========================================
// SEEDED MULTI-VENDOR MERCHANTS
// ==========================================
export const INITIAL_MERCHANTS: Merchant[] = [
  {
    id: 'merch_2',
    shopName: 'Hassan Digital & Electronics',
    slug: 'HassanElectronics',
    ownerId: '08034567890',
    ownerName: 'Hassan Umar',
    phone: '08034567890',
    businessType: 'Electronics & Generators',
    location: 'Computer Village Ikeja, Shop 8 / Wuse Market',
    cac: 'RC-1928374',
    kycNumber: '22194857201',
    shopPhoto: 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=800&auto=format&fit=crop&q=80',
    rating: 4.8,
    totalSales: 890000,
    completedOrdersCount: 19,
    deliveryFeeAbuja: 1500,
    deliveryFeeInterstate: 3500,
    pickupAddress: 'Shop 8 Otigba Plaza, Computer Village, Ikeja (Branch: Wuse Market Abuja)',
    pickupNote: 'Testing bench available for live device checks.',
    pendingBalance: 80000,
    availableBalance: 210000,
    status: 'active',
    createdAt: '2026-02-18T10:30:00.000Z',
  },
  {
    id: 'merch_3',
    shopName: 'Zainab Royal Fabrics & Shadda',
    slug: 'ZainabFabrics',
    ownerId: '08091234567',
    ownerName: 'Zainab Aliyu Hassan',
    phone: '08091234567',
    businessType: 'Clothes & Textiles',
    location: 'Terminus Market Jos, Line 3 Shop 14',
    cac: 'BN-3920194',
    kycNumber: '22301948572',
    shopPhoto: 'https://images.unsplash.com/photo-1593030761757-71fae45fa0e7?w=800&auto=format&fit=crop&q=80',
    rating: 5.0,
    totalSales: 320000,
    completedOrdersCount: 42,
    deliveryFeeAbuja: 1200,
    deliveryFeeInterstate: 2500,
    pickupAddress: 'Terminus Market Line 3 Shop 14, Ahmadu Bello Way, Jos',
    pickupNote: 'Free gift cap with every 3-piece Shadda purchase.',
    pendingBalance: 25000,
    availableBalance: 98000,
    status: 'active',
    createdAt: '2026-02-20T11:00:00.000Z',
  },
  {
    id: 'merch_4',
    shopName: 'Al-Ameen Solar & Inverters',
    slug: 'AlAmeenSolar',
    ownerId: '08055667788',
    ownerName: 'Al-Ameen Garba',
    phone: '08055667788',
    businessType: 'Appliances & Solar',
    location: 'Main Market Jos / Garki Market Abuja',
    cac: 'RC-2049182',
    kycNumber: '22149586719',
    shopPhoto: 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=800&auto=format&fit=crop&q=80',
    rating: 4.9,
    totalSales: 1250000,
    completedOrdersCount: 14,
    deliveryFeeAbuja: 2000,
    deliveryFeeInterstate: 4000,
    pickupAddress: 'Main Market Transport Plaza Shop 5, Jos',
    pickupNote: 'Solar technician on site for testing & demo.',
    pendingBalance: 0,
    availableBalance: 340000,
    status: 'active',
    createdAt: '2026-02-22T14:00:00.000Z',
  },
  {
    id: 'ihsuba_enterprise_id',
    shopName: 'IHSUBA ENTERPRISE',
    slug: 'ihsuba-enterprise',
    ownerId: '08033333331',
    ownerName: 'Ihsuba Enterprise',
    phone: '08033333331',
    businessType: 'Appliances & Solar',
    location: 'Wuse Market Abuja, Block C Shop 15',
    cac: 'RC-4920194',
    kycNumber: '22910482019',
    shopPhoto: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=800&auto=format&fit=crop&q=80',
    rating: 5.0,
    totalSales: 350000,
    completedOrdersCount: 0,
    deliveryFeeAbuja: 1000,
    deliveryFeeInterstate: 3000,
    pickupAddress: 'Wuse Market Block C Shop 15, Wuse 2, Abuja',
    pickupNote: 'Call shop manager on arrival.',
    pendingBalance: 350000,
    availableBalance: 0,
    status: 'active',
    createdAt: '2026-02-25T08:00:00.000Z',
  },
  {
    id: 'hadiza_store_id',
    shopName: 'Hadiza store mall',
    slug: 'hadiza-store-mall',
    ownerId: '08033333332',
    ownerName: 'Hadiza Store',
    phone: '08033333332',
    businessType: 'Foodstuffs & Provisions',
    location: 'Terminus Market Jos, Line 2 Shop 8',
    cac: 'RC-8392011',
    kycNumber: '22049182740',
    shopPhoto: 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?w=800&auto=format&fit=crop&q=80',
    rating: 4.9,
    totalSales: 126000,
    completedOrdersCount: 0,
    deliveryFeeAbuja: 1200,
    deliveryFeeInterstate: 3000,
    pickupAddress: 'Terminus Market Line 2 Shop 8, Jos',
    pickupNote: 'Store open daily 8:00 AM - 6:00 PM',
    pendingBalance: 126000,
    availableBalance: 0,
    status: 'active',
    createdAt: '2026-02-26T09:00:00.000Z',
  },
];

export const INITIAL_MERCHANT_REQUESTS: MerchantRequest[] = [];

export const INITIAL_MARKET_INVENTORY: MarketProduct[] = [];

export const INITIAL_MARKET_ORDERS: MarketOrder[] = [
  {
    id: 'NM-47224',
    customerId: '08134567890',
    customerUserId: '08134567890',
    customerName: 'Habiba Bello',
    customerPhone: '08134567890',
    items: [
      {
        productId: 'MK-TEA-25F',
        name: 'Teapot 25f',
        price: 350000,
        quantity: 1,
        image: 'https://images.unsplash.com/photo-1576092768241-dec231879fc3?w=800&auto=format&fit=crop&q=80',
        category: 'Appliances & Solar',
        merchantId: 'ihsuba_enterprise_id',
        merchantShopName: 'IHSUBA ENTERPRISE',
      },
    ],
    subtotal: 350000,
    deliveryFee: 0,
    total: 350000,
    deliveryLocation: 'FCT Abuja',
    address: {
      fullName: 'Habiba Bello',
      phone: '08134567890',
      state: 'FCT Abuja',
      lga: 'Abuja Municipal',
      fullAddress: 'Plot 88, Wuse 2, Abuja',
    },
    status: 'Pending',
    paymentMethod: 'wallet',
    trackingNumber: 'TRK-47224-NAZ',
    trackingTimeline: [
      { status: 'Ordered', date: 'Today, 11:20 AM', note: 'Escrow payment secured from customer wallet (₦350,000)', completed: true },
      { status: 'Packed', date: 'Today, 11:25 AM', note: 'Teapot 25f packed and waiting for customer pickup', completed: true },
      { status: 'Shipped', date: 'Ready', note: 'Ready for customer pickup at IHSUBA ENTERPRISE', completed: true },
      { status: 'Out for Delivery', date: 'Pending', note: 'Customer arriving at store', completed: false },
      { status: 'Delivered', date: 'Pending Secret Key', note: 'Customer inspects item and provides Secret Key (849201) to release ₦350,000', completed: false },
    ],
    date: 'Today, 11:20 AM',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    merchantId: 'ihsuba_enterprise_id',
    merchantShopName: 'IHSUBA ENTERPRISE',
    merchantPhone: '08033333331',
    merchantLocation: 'Wuse Market Abuja, Block C Shop 15',
    merchantPickupAddress: 'Wuse Market Block C Shop 15, Wuse 2, Abuja',
    deliveryOption: 'pickup',
    transportFee: 0,
    secretKey: '849201',
    escrowStatus: 'pending_delivery',
    fundsReleased: false,
  },
  {
    id: 'NM-47225',
    customerId: '08134567890',
    customerUserId: '08134567890',
    customerName: 'Habiba Bello',
    customerPhone: '08134567890',
    items: [
      {
        productId: 'MK-ONGA-01',
        name: 'Onga cube',
        price: 56000,
        quantity: 1,
        image: 'https://images.unsplash.com/photo-1596040033229-a9821ebd058d?w=800&auto=format&fit=crop&q=80',
        category: 'Foodstuffs & Provisions',
        merchantId: 'hadiza_store_id',
        merchantShopName: 'Hadiza store mall',
      },
      {
        productId: 'MK-SPAG-01',
        name: 'GOLDEN SPAGHETTI PENNY',
        price: 70000,
        quantity: 1,
        image: 'https://images.unsplash.com/photo-1621996346565-e3d5d62810d2?w=800&auto=format&fit=crop&q=80',
        category: 'Foodstuffs & Provisions',
        merchantId: 'hadiza_store_id',
        merchantShopName: 'Hadiza store mall',
      },
    ],
    subtotal: 126000,
    deliveryFee: 0,
    total: 126000,
    deliveryLocation: 'FCT Abuja',
    address: {
      fullName: 'Habiba Bello',
      phone: '08134567890',
      state: 'FCT Abuja',
      lga: 'Abuja Municipal',
      fullAddress: 'Plot 88, Wuse 2, Abuja',
    },
    status: 'Pending',
    paymentMethod: 'wallet',
    trackingNumber: 'TRK-47225-NAZ',
    trackingTimeline: [
      { status: 'Ordered', date: 'Today, 11:20 AM', note: 'Escrow payment secured from customer wallet (₦126,000)', completed: true },
      { status: 'Packed', date: 'Today, 11:28 AM', note: 'Items packed and packaged at Hadiza store mall', completed: true },
      { status: 'Shipped', date: 'Ready', note: 'Ready for customer pickup at Hadiza store mall', completed: true },
      { status: 'Out for Delivery', date: 'Pending', note: 'Customer arriving at store', completed: false },
      { status: 'Delivered', date: 'Pending Secret Key', note: 'Customer inspects items and provides Secret Key (392015) to release ₦126,000', completed: false },
    ],
    date: 'Today, 11:20 AM',
    createdAt: new Date(Date.now() - 3500000).toISOString(),
    merchantId: 'hadiza_store_id',
    merchantShopName: 'Hadiza store mall',
    merchantPhone: '08033333332',
    merchantLocation: 'Terminus Market Jos, Line 2 Shop 8',
    merchantPickupAddress: 'Terminus Market Line 2 Shop 8, Jos',
    deliveryOption: 'pickup',
    transportFee: 0,
    secretKey: '392015',
    escrowStatus: 'pending_delivery',
    fundsReleased: false,
  },
  {
    id: 'NM-94812',
    customerId: '08166874297',
    customerUserId: '08166874297',
    customerName: 'Radiya Aliyu',
    customerPhone: '08166874297',
    items: [
      {
        productId: 'MK-101',
        name: 'Royal Austrian Getzner Shadda Kaftan & Cap (3-Piece)',
        price: 48750,
        quantity: 1,
        image: 'https://images.unsplash.com/photo-1593030761757-71fae45fa0e7?w=800&auto=format&fit=crop&q=80',
        category: 'Clothes & Fashion',
        variation: 'White / Gold Cap',
        merchantId: 'merch_3',
        merchantShopName: 'Zainab Royal Fabrics & Shadda',
      },
    ],
    subtotal: 48750,
    deliveryFee: 1200,
    total: 49950,
    deliveryLocation: 'FCT Abuja',
    address: {
      fullName: 'Radiya Aliyu',
      phone: '08166874297',
      state: 'FCT Abuja',
      lga: 'Abuja Municipal',
      fullAddress: 'Plot 412, Constitution Avenue, Central Business District, Abuja',
      landmark: 'Near Federal Ministry of Finance',
    },
    status: 'Approved',
    paymentMethod: 'wallet',
    trackingNumber: 'TRK-94812-NAZ',
    trackingTimeline: [
      { status: 'Ordered', date: '2026-03-10 09:30', note: 'Escrow payment verified from wallet balance', completed: true },
      { status: 'Packed', date: '2026-03-10 14:15', note: 'Quality checked and securely packaged by merchant', completed: true },
      { status: 'Shipped', date: '2026-03-11 08:00', note: 'Handed over to Naznet Logistics Rider', completed: true },
      { status: 'Out for Delivery', date: '2026-03-11 11:20', note: 'Rider en route to delivery address', completed: false },
      { status: 'Delivered', date: 'Pending release', note: 'Customer inspects item and provides Secret Key', completed: false },
    ],
    date: '10 Mar 2026, 09:30 AM',
    createdAt: '2026-03-10T09:30:00.000Z',
    merchantId: 'merch_3',
    merchantShopName: 'Zainab Royal Fabrics & Shadda',
    merchantPhone: '08091234567',
    merchantLocation: 'Terminus Market, Jos',
    merchantPickupAddress: 'Terminus Market Line 3 Shop 14, Jos',
    deliveryOption: 'delivery',
    transportFee: 1200,
    secretKey: '842913',
    escrowStatus: 'pending_delivery',
    fundsReleased: false,
  },
];

export const INITIAL_MARKET_REVIEWS: MarketReview[] = [
  {
    id: 'rev-1',
    productId: 'MK-101',
    productName: 'Royal Austrian Getzner Shadda Kaftan & Cap (3-Piece)',
    customerName: 'Ibrahim Y.',
    rating: 5,
    comment: 'Top quality original Getzner! Delivered promptly and the escrow secret key system gave me 100% peace of mind.',
    date: '2026-03-08',
    approved: true,
  },
  {
    id: 'rev-2',
    productId: 'MK-301',
    productName: 'Infinix Hot 40 Pro (256GB + 8GB RAM, 108MP Camera)',
    customerName: 'Fatima M.',
    rating: 5,
    comment: 'Super fast phone, genuine warranty seal. Picked up directly at Aisha Phones Wuse Market for free. Highly recommended!',
    date: '2026-03-09',
    approved: true,
  },
];

// ==========================================
// MULTI-VENDOR ESCROW STATE SYNC & HELPERS
// ==========================================

export const syncAppState = () => {
  if (typeof window !== 'undefined') {
    (window as any).appState = (window as any).appState || {};
    const merchants = getMerchants();
    (window as any).appState.merchants = merchants;
    (window as any).appState.merchantRequests = getMerchantRequests();
    (window as any).appState.orders = getMarketOrders();
    (window as any).appState.marketInventory = getMarketInventory();

    const currUser = getCurrentNaznetUser();
    const currId = currUser?.phone || currUser?.id || currUser?.accountNumber;
    (window as any).appState.wishlist = getAllWishlistEntries();
    (window as any).appState.myWishlist = getMarketWishlist(currId);
    (window as any).appState.cart = getMarketCart(currId);

    // Find current merchant for active user
    const currMerchant =
      merchants.find(
        (m) =>
          m.phone === currUser.phone ||
          m.ownerId === currUser.phone ||
          m.ownerId === currUser.account ||
          m.ownerId === currUser.accountNumber
      );

    if (currMerchant) {
      (window as any).appState.merchantData = {
        id: currMerchant.id,
        shopName: currMerchant.shopName,
        pendingBalance: typeof currMerchant.pendingBalance === 'number' ? currMerchant.pendingBalance : 0,
        availableBalance: typeof currMerchant.availableBalance === 'number' ? currMerchant.availableBalance : 0,
      };
    }
  }
};

/**
 * Generate 6-digit Secret Key for Escrow protection
 */
export const generateSecretKey = (): string => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

// ------------------------------------------
// MERCHANTS STORAGE
// ------------------------------------------

export const getMerchants = (): Merchant[] => {
  try {
    const raw = localStorage.getItem('naznet_market_merchants');
    let merchants: Merchant[] = raw ? JSON.parse(raw) : [...INITIAL_MERCHANTS];
    if (!Array.isArray(merchants) || merchants.length === 0) {
      merchants = [...INITIAL_MERCHANTS];
    }

    // Filter out deleted test users (Aisha, Adamu, Jafaru, Gurtatu, Samir)
    const deletedKeywords = ['aisha', 'adamu', 'jafaru', 'gurtatu', 'samir', '08078920346', '08011111111', '08022222222', '08166825287', '08160234690', '08160334680', '08120852865'];
    merchants = merchants.filter((m) => {
      const t = `${m.shopName} ${m.ownerName} ${m.phone} ${m.ownerId}`.toLowerCase();
      if (t.includes('08160334690') || t.includes('nazif') || t.includes('ihsuba') || t.includes('hadiza')) return true;
      return !deletedKeywords.some((k) => t.includes(k));
    });

    // Ensure IHSUBA ENTERPRISE and Hadiza store mall exist
    const hasIhsuba = merchants.some((m) => m.id === 'ihsuba_enterprise_id' || m.shopName.toLowerCase().includes('ihsuba'));
    if (!hasIhsuba) {
      const ihsuba = INITIAL_MERCHANTS.find((m) => m.id === 'ihsuba_enterprise_id');
      if (ihsuba) {
        merchants.push(ihsuba);
        localStorage.setItem('naznet_market_merchants', JSON.stringify(merchants));
      }
    }
    const hasHadiza = merchants.some((m) => m.id === 'hadiza_store_id' || m.shopName.toLowerCase().includes('hadiza'));
    if (!hasHadiza) {
      const hadiza = INITIAL_MERCHANTS.find((m) => m.id === 'hadiza_store_id');
      if (hadiza) {
        merchants.push(hadiza);
        localStorage.setItem('naznet_market_merchants', JSON.stringify(merchants));
      }
    }

    return merchants;
  } catch {
    return INITIAL_MERCHANTS;
  }
};

/**
 * Remove products & orders belonging to deleted test accounts (Adamu, Jafaru, Aisha, Gurtatu, Samir)
 */
export const cleanDeletedUsersMarketData = () => {
  try {
    const deletedTerms = ['aisha', 'adamu', 'jafaru', 'gurtatu', 'samir', '08011111111', '08022222222', '08166825287', '08160234690', '08160334680', '08120852865', '08078920346'];

    // 1. Clean Merchants
    const rawMerchants = localStorage.getItem('naznet_market_merchants');
    if (rawMerchants) {
      try {
        const parsed: Merchant[] = JSON.parse(rawMerchants);
        const filtered = parsed.filter((m) => {
          const t = `${m.shopName} ${m.ownerName} ${m.phone} ${m.ownerId}`.toLowerCase();
          if (t.includes('08160334690') || t.includes('nazif') || t.includes('ihsuba') || t.includes('hadiza')) return true;
          return !deletedTerms.some((k) => t.includes(k));
        });
        localStorage.setItem('naznet_market_merchants', JSON.stringify(filtered));
      } catch {}
    }

    // 2. Clean Products
    const rawInv = localStorage.getItem('naznet_market_inventory');
    if (rawInv) {
      try {
        const parsed: MarketProduct[] = JSON.parse(rawInv);
        const filtered = parsed.filter((p) => {
          const t = `${p.merchantShopName || ''} ${p.merchantPhone || ''} ${p.merchantId || ''}`.toLowerCase();
          if (t.includes('08160334690') || t.includes('nazif') || t.includes('ihsuba') || t.includes('hadiza')) return true;
          return !deletedTerms.some((k) => t.includes(k));
        });
        localStorage.setItem('naznet_market_inventory', JSON.stringify(filtered));
      } catch {}
    }

    // 3. Clean Orders
    const rawOrders = localStorage.getItem('naznet_market_orders');
    if (rawOrders) {
      try {
        const parsed: MarketOrder[] = JSON.parse(rawOrders);
        const filtered = parsed.filter((o) => {
          const t = `${o.customerName || ''} ${o.customerPhone || ''} ${o.merchantShopName || ''} ${o.merchantPhone || ''}`.toLowerCase();
          if (t.includes('08160334690') || t.includes('nazif') || t.includes('radiya') || t.includes('08166874297') || t.includes('habiba') || t.includes('ihsuba') || t.includes('hadiza')) return true;
          return !deletedTerms.some((k) => t.includes(k));
        });
        localStorage.setItem('naznet_market_orders', JSON.stringify(filtered));
      } catch {}
    }

    syncAppState();
    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
    window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
  } catch (err) {
    console.error('Failed to clean deleted users market data:', err);
  }
};

if (typeof window !== 'undefined') {
  (window as any).naznetCleanMarketData = cleanDeletedUsersMarketData;
  window.addEventListener('naznet_clean_market_data', cleanDeletedUsersMarketData);
}

export const saveMerchants = (merchants: Merchant[]): void => {
  try {
    localStorage.setItem('naznet_market_merchants', JSON.stringify(merchants));
    syncAppState();
    window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_merchants' }));
  } catch (err) {
    console.error('Failed to save merchants:', err);
  }
};

export const getMerchantById = (merchantId: string): Merchant | null => {
  const merchants = getMerchants();
  return merchants.find((m) => m.id === merchantId || m.slug.toLowerCase() === merchantId.toLowerCase()) || null;
};

export const getMerchantByPhone = (phone: string): Merchant | null => {
  if (!phone) return null;
  const clean = phone.replace(/\D/g, '');
  const merchants = getMerchants();
  return merchants.find((m) => m.phone.replace(/\D/g, '') === clean || m.ownerId.replace(/\D/g, '') === clean) || null;
};

// ------------------------------------------
// MERCHANT REQUESTS STORAGE & ONBOARDING
// ------------------------------------------

export const getMerchantRequests = (): MerchantRequest[] => {
  try {
    const raw = localStorage.getItem('naznet_merchant_requests');
    let list: MerchantRequest[] = [];
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    }
    // Filter out old hardcoded demo requests (Danladi, Khadija)
    list = list.filter((r) => {
      const t = `${r.shopName || ''} ${r.ownerName || ''} ${r.phone || ''}`.toLowerCase();
      return !t.includes('danladi') && !t.includes('khadija modest abayas') && !t.includes('08061239874') && !t.includes('08023456781');
    });
    return list;
  } catch {
    return [];
  }
};

export const saveMerchantRequests = (requests: MerchantRequest[]): void => {
  try {
    localStorage.setItem('naznet_merchant_requests', JSON.stringify(requests));
    syncAppState();
    window.dispatchEvent(new CustomEvent('naznet_merchant_requests_updated'));
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_merchant_requests' }));
  } catch (err) {
    console.error('Failed to save merchant requests:', err);
  }
};

export const submitMerchantRequest = (data: {
  shopName: string;
  ownerName: string;
  phone: string;
  businessType: string;
  location: string;
  cac?: string;
  kycNumber?: string;
  shopPhoto?: string;
  referredBy?: string;
}): { success: boolean; request: MerchantRequest } => {
  const requests = getMerchantRequests();
  const slug = data.shopName
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 20) || `Shop${Date.now().toString().slice(-4)}`;

  const newReq: MerchantRequest = {
    id: `REQ-${Date.now().toString().slice(-5)}`,
    shopName: data.shopName.trim(),
    slug,
    ownerName: data.ownerName.trim(),
    phone: data.phone.trim(),
    businessType: data.businessType.trim(),
    location: data.location.trim(),
    cac: data.cac?.trim(),
    kycNumber: data.kycNumber?.trim(),
    shopPhoto: data.shopPhoto || 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=800&auto=format&fit=crop&q=80',
    status: 'pending',
    referredBy: data.referredBy || 'Direct',
    createdAt: new Date().toISOString(),
  };

  saveMerchantRequests([newReq, ...requests]);
  return { success: true, request: newReq };
};

export const approveMerchantRequest = (requestId: string): { success: boolean; merchant?: Merchant; message: string } => {
  const requests = getMerchantRequests();
  const reqIdx = requests.findIndex((r) => r.id === requestId);
  if (reqIdx === -1) {
    return { success: false, message: 'Merchant request not found.' };
  }

  const req = requests[reqIdx];
  req.status = 'approved';
  req.approvedAt = new Date().toISOString();
  saveMerchantRequests(requests);

  // Check if merchant already exists
  const merchants = getMerchants();
  const existingIdx = merchants.findIndex((m) => m.phone === req.phone || m.id === `merch_${req.id}`);

  let merchant: Merchant;
  if (existingIdx !== -1) {
    merchants[existingIdx].status = 'active';
    merchants[existingIdx].shopName = req.shopName;
    merchants[existingIdx].location = req.location;
    merchant = merchants[existingIdx];
  } else {
    merchant = {
      id: `merch_${Date.now()}`,
      shopName: req.shopName,
      slug: req.slug,
      ownerId: req.phone,
      ownerName: req.ownerName,
      phone: req.phone,
      businessType: req.businessType,
      location: req.location,
      cac: req.cac,
      kycNumber: req.kycNumber,
      shopPhoto: req.shopPhoto,
      rating: 5.0,
      totalSales: 0,
      completedOrdersCount: 0,
      deliveryFeeAbuja: 1000,
      deliveryFeeInterstate: 3000,
      pickupAddress: req.location,
      pickupNote: 'Open Mon - Sat 8:30 AM - 6:00 PM. Call shop owner on arrival.',
      pendingBalance: 0,
      availableBalance: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    merchants.push(merchant);
  }

  saveMerchants(merchants);

  // Mark user as merchant in user storage & appState
  try {
    const users = getUsersV3();
    const uIdx = users.findIndex(
      (u) =>
        u.phone === req.phone ||
        u.phone.endsWith(req.phone.slice(-10)) ||
        (u.name && req.ownerName && u.name.toLowerCase() === req.ownerName.toLowerCase())
    );
    if (uIdx !== -1) {
      users[uIdx].isMerchant = true;
      users[uIdx].merchantId = merchant.id || 'MRCH-001';
      users[uIdx].shopName = merchant.shopName;
      saveUsersV3(users);

      const curr = getCurrentNaznetUser();
      if (curr && (curr.phone === users[uIdx].phone || curr.accountNumber === users[uIdx].accountNumber)) {
        setCurrentUserV3(users[uIdx]);
      }
    }

    if (typeof window !== 'undefined') {
      const appUser = (window as any).appState?.currentUser;
      if (appUser && (appUser.phone === req.phone || appUser.phone?.endsWith(req.phone.slice(-10)))) {
        appUser.isMerchant = true;
        appUser.merchantId = merchant.id || 'MRCH-001';
        appUser.shopName = merchant.shopName;
      }
    }
    localStorage.setItem('naznet_user_is_merchant', 'true');
    localStorage.setItem('naznet_active_merchant_id', merchant.id);
    window.dispatchEvent(new CustomEvent('naznet_merchants_updated', { detail: merchant }));
    window.dispatchEvent(new CustomEvent('naznet_users_updated'));
  } catch {}

  return { success: true, merchant, message: `Merchant "${merchant.shopName}" approved successfully! Store link: /store/${merchant.slug}` };
};

export const rejectMerchantRequest = (requestId: string, reason?: string): { success: boolean; message: string } => {
  const requests = getMerchantRequests();
  const reqIdx = requests.findIndex((r) => r.id === requestId);
  if (reqIdx === -1) {
    return { success: false, message: 'Request not found.' };
  }

  requests[reqIdx].status = 'rejected';
  requests[reqIdx].rejectionReason = reason || 'Requirements not satisfied. Please verify physical store details.';
  saveMerchantRequests(requests);
  return { success: true, message: 'Merchant request rejected.' };
};

// ------------------------------------------
// ESCROW ORDERS & SECRET KEY VERIFICATION
// ------------------------------------------

export const getMarketOrders = (): MarketOrder[] => {
  try {
    const raw = localStorage.getItem('naznet_market_orders');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Filter out hardcoded fake demo seed orders
    return parsed.filter(
      (o: any) => o && !['NM-47224', 'NM-47225', 'NM-94812'].includes(String(o.id || ''))
    );
  } catch {
    return [];
  }
};

export const saveMarketOrders = (orders: MarketOrder[]): void => {
  try {
    localStorage.setItem('naznet_market_orders', JSON.stringify(orders));
    syncAppState();
    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
    window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_orders' }));
  } catch (err) {
    console.error('Failed to save market orders:', err);
  }
};

/**
 * Creates Escrow-protected orders split by merchant:
 * 1. Groups items strictly by item.merchantId
 * 2. Deducts TOTAL cart sum from customer wallet ONCE
 * 3. For each merchant, creates a separate order with unique Order ID and unique 6-digit Secret Key
 * 4. Credits each merchant's PENDING balance ONLY by their own order total
 * 5. Returns created orders and keys
 */
export const createEscrowOrder = (data: {
  customerName: string;
  customerPhone: string;
  items: MarketOrderItem[];
  subtotal: number;
  deliveryOption: 'delivery' | 'pickup';
  transportFee: number;
  total: number;
  deliveryLocation: string;
  address: MarketOrderAddress;
  merchantId?: string;
  merchantShopName?: string;
  merchantPhone?: string;
  merchantLocation?: string;
  merchantPickupAddress?: string;
  merchantPickupNote?: string;
}): {
  success: boolean;
  orders?: MarketOrder[];
  order?: MarketOrder;
  secretKey?: string;
  allKeys?: { orderId: string; merchant: string; secretKey: string; total: number }[];
  error?: string;
} => {
  const {
    customerName,
    customerPhone,
    items,
    deliveryOption,
    transportFee,
    deliveryLocation,
    address,
  } = data;

  if (!items || items.length === 0) {
    return { success: false, error: 'Cannot create order with an empty cart.' };
  }

  const inventory = getMarketInventory();
  const merchants = getMerchants();

  // 1. Group items strictly by item.merchantId (fallback to product inventory or provided merchantId)
  const groupedByMerchant: Record<string, MarketOrderItem[]> = {};
  items.forEach((item) => {
    let mId = item.merchantId;
    if (!mId) {
      const prod = inventory.find((p) => String(p.id) === String(item.productId));
      mId = prod?.merchantId;
    }
    if (!mId) {
      mId = data.merchantId || item.merchantShopName || 'merchant_store';
    }

    const merch = merchants.find((m) => m.id === mId || (item.merchantShopName && m.shopName === item.merchantShopName));
    const resolvedMerchantId = merch?.id || mId;
    const resolvedMerchantName = item.merchantShopName || merch?.shopName || 'Naznet Store';

    const enrichedItem: MarketOrderItem = {
      ...item,
      merchantId: resolvedMerchantId,
      merchantShopName: resolvedMerchantName,
    };

    if (!groupedByMerchant[resolvedMerchantId]) {
      groupedByMerchant[resolvedMerchantId] = [];
    }
    groupedByMerchant[resolvedMerchantId].push(enrichedItem);
  });

  // 2. Calculate grand total across all items + transport fee
  const overallSubtotal = items.reduce(
    (sum, it) => sum + safeAmount(it.price, 0) * safeQuantity(it.quantity, 1),
    0
  );
  const grandTotal = overallSubtotal + (transportFee || 0);

  const current = getCurrentNaznetUser();
  const buyerId = customerPhone || current.phone || current.accountNumber;

  // 3. Deduct TOTAL sum from customer wallet ONCE
  const merchantCount = Object.keys(groupedByMerchant).length;
  const deductRes = deductBalance(buyerId, grandTotal, 'Naznet Market Purchase (Escrow)', {
    category: 'transfer',
    title: `Market Order (${merchantCount} Store${merchantCount > 1 ? 's' : ''})`,
    service: 'Naznet Market Escrow',
    details: `Escrow payment for ${items.length} item(s) from ${merchantCount} merchant(s). Delivery: ${deliveryOption === 'delivery' ? 'Deliver to me' : 'Store Pickup (FREE)'}`,
  });

  if (!deductRes.success) {
    return { success: false, error: deductRes.error || 'Insufficient funds in Naznet Wallet.' };
  }

  // 4. For each merchant, create separate order with UNIQUE Order ID and UNIQUE 6-digit Secret Key
  const createdOrders: MarketOrder[] = [];
  const allKeys: { orderId: string; merchant: string; secretKey: string; total: number }[] = [];
  const transportFeePerMerchant = deliveryOption === 'delivery' ? Math.round((transportFee || 0) / merchantCount) : 0;

  for (const [merchId, merchItems] of Object.entries(groupedByMerchant)) {
    const merch = merchants.find((m) => m.id === merchId) || {
      id: merchId,
      shopName: merchItems[0]?.merchantShopName || 'Naznet Store',
      phone: '08078920346',
      location: 'Wuse Market, Abuja',
      pickupAddress: 'Wuse Market Block B Shop 4, Abuja',
      pickupNote: 'Open Mon-Sat 8:30 AM - 6:00 PM',
      pendingBalance: 0,
      availableBalance: 0,
    } as Merchant;

    const groupSubtotal = merchItems.reduce(
      (s, it) => s + safeAmount(it.price, 0) * safeQuantity(it.quantity, 1),
      0
    );
    const groupTotal = groupSubtotal + transportFeePerMerchant;

    // Escrow: ONLY this merchant's pending balance increases by groupTotal!
    const mIdx = merchants.findIndex((m) => m.id === merch.id);
    if (mIdx !== -1) {
      merchants[mIdx].pendingBalance = (merchants[mIdx].pendingBalance || 0) + groupTotal;
    }

    const secretKey = generateSecretKey();
    const orderId = `NM-${Math.floor(10000 + Math.random() * 90000)}`;
    const now = new Date();

    const newOrder: MarketOrder = {
      id: orderId,
      customerId: buyerId,
      customerUserId: String(current.id || buyerId),
      customerName,
      customerPhone,
      items: merchItems,
      subtotal: groupSubtotal,
      deliveryFee: transportFeePerMerchant,
      total: groupTotal,
      deliveryLocation,
      address: {
        ...address,
        fullAddress: deliveryOption === 'delivery' ? address.fullAddress : merch.pickupAddress,
      },
      status: 'Pending',
      paymentMethod: 'wallet',
      trackingNumber: `TRK-${orderId}-NAZ`,
      trackingTimeline: [
        { status: 'Ordered', date: now.toLocaleString('en-NG'), note: `Escrow payment secured (₦${groupTotal.toLocaleString()})`, completed: true },
        { status: 'Packed', date: now.toLocaleString('en-NG'), note: `Order sent to ${merch.shopName} for packaging`, completed: true },
        { status: 'Shipped', date: 'Pending', note: deliveryOption === 'delivery' ? 'Rider dispatched' : `Ready for customer pickup at ${merch.shopName}`, completed: false },
        { status: 'Out for Delivery', date: 'Pending', note: deliveryOption === 'delivery' ? 'Out for delivery' : 'Awaiting customer store arrival', completed: false },
        { status: 'Delivered', date: 'Pending Secret Key release', note: `Customer inspects items and gives Secret Key (${secretKey}) to release funds`, completed: false },
      ],
      date: now.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' }),
      createdAt: now.toISOString(),
      merchantId: merch.id,
      merchantShopName: merch.shopName,
      merchantPhone: merch.phone,
      merchantLocation: merch.location,
      merchantPickupAddress: merch.pickupAddress,
      merchantPickupNote: merch.pickupNote,
      deliveryOption,
      transportFee: transportFeePerMerchant,
      secretKey,
      escrowStatus: 'pending_delivery',
      fundsReleased: false,
    };

    createdOrders.push(newOrder);
    allKeys.push({
      orderId,
      merchant: merch.shopName,
      secretKey,
      total: groupTotal,
    });
  }

  // 5. Save updated merchants with credited pendingBalances
  saveMerchants(merchants);

  // 6. Sync orders strictly to Supabase with buyer_id/seller_id (never store shared orders in localStorage)
  try {
    const currUser = getCurrentNaznetUser();
    const resolvedUuid =
      currUser?.id && isValidUuid(String(currUser.id)) ? String(currUser.id) : null;
    if (resolvedUuid) {
      for (const ord of createdOrders) {
        const qty = safeQuantity(ord.items?.[0]?.quantity, 1);
        const unitPrice = safeAmount(ord.items?.[0]?.price, ord.total);
        const sellerUuid = isValidUuid(ord.sellerId) ? ord.sellerId : null;
        const shopUuid = isValidUuid(ord.merchantId) ? ord.merchantId : null;
        insertOrderSchemaAdaptive({
          buyer_id: resolvedUuid,
          user_id: resolvedUuid,
          customer_id: resolvedUuid,
          seller_id: sellerUuid,
          merchant_id: sellerUuid,
          shop_id: shopUuid,
          buyer_phone: ord.customerPhone || currUser?.phone || null,
          store_name: ord.merchantShopName,
          product_name: ord.items?.[0]?.name || ord.merchantShopName,
          product_image: ord.items?.[0]?.image || null,
          quantity: qty,
          unit_price: unitPrice,
          secret_key: ord.secretKey || null,
          escrow_secret_key: ord.secretKey || null,
          total: safeAmount(ord.total, 0),
          total_amount: safeAmount(ord.total, 0),
          escrow_amount: safeAmount(ord.total, 0),
          status: String(ord.status || 'pending').toLowerCase(),
          items: ord.items,
        }).then(({ error }) => {
          if (error) console.warn('Supabase order insert error:', error.message);
        });
      }
    }
  } catch (err) {
    console.warn('Supabase order sync note:', err);
  }

  // 7. Decrement inventory stock
  items.forEach((item) => {
    const pIdx = inventory.findIndex((p) => String(p.id) === String(item.productId));
    if (pIdx !== -1) {
      inventory[pIdx].stock = Math.max(0, inventory[pIdx].stock - item.quantity);
      inventory[pIdx].sold = (inventory[pIdx].sold || 0) + item.quantity;
    }
  });
  saveMarketInventory(inventory);

  return {
    success: true,
    orders: createdOrders,
    order: createdOrders[0],
    secretKey: createdOrders[0]?.secretKey,
    allKeys,
  };
};

export const createMultiVendorEscrowOrders = createEscrowOrder;

/**
 * Release Escrow Funds using Secret Key:
 * 1. Checks matching secret key from customer
 * 2. Moves money from merchant.pendingBalance to merchant.availableBalance
 * 3. Sets order status to 'completed'
 */
export const releaseEscrowFundsWithSecretKey = (
  orderId: string,
  secretKeyInput: string
): { success: boolean; message: string; order?: MarketOrder; newBalance?: number } => {
  const cleanInput = secretKeyInput.trim();
  const orders = getMarketOrders();
  const orderIdx = orders.findIndex((o) => o.id === orderId);

  if (orderIdx === -1) {
    return { success: false, message: 'Order not found.' };
  }

  const order = orders[orderIdx];

  if (order.fundsReleased || order.escrowStatus === 'completed') {
    return { success: false, message: 'Funds for this order have already been released!' };
  }

  if (order.secretKey !== cleanInput) {
    return { success: false, message: 'Invalid Secret Key - Ask customer again.' };
  }

  // Matching key! Release escrow funds to merchant's shop available balance
  const amountToRelease = order.total;
  const merchants = getMerchants();
  const merchIdx = merchants.findIndex((m) => m.id === order.merchantId || m.shopName === order.merchantShopName);

  let newPending = 0;
  let newAvailable = 0;

  // 1. Move from pendingBalance to availableBalance in Merchant Shop
  if (merchIdx !== -1) {
    const merchant = merchants[merchIdx];
    merchant.pendingBalance = Math.max(0, (merchant.pendingBalance || 0) - amountToRelease);
    merchant.availableBalance = (merchant.availableBalance || 0) + amountToRelease;
    merchant.totalSales = (merchant.totalSales || 0) + amountToRelease;
    merchant.completedOrdersCount = (merchant.completedOrdersCount || 0) + 1;
    newPending = merchant.pendingBalance;
    newAvailable = merchant.availableBalance;
    saveMerchants(merchants);
  }

  // NOTE: Home balance (currentUser.balance) DOES NOT change yet. Funds are in Shop Available ready to claim!

  // 2. Update order status to completed
  order.status = 'Delivered';
  order.escrowStatus = 'completed';
  order.fundsReleased = true;
  order.completedAt = new Date().toISOString();
  order.secretKeyEnteredByMerchant = cleanInput;
  if (order.trackingTimeline && order.trackingTimeline.length >= 5) {
    order.trackingTimeline[2].completed = true;
    order.trackingTimeline[3].completed = true;
    order.trackingTimeline[4].completed = true;
    order.trackingTimeline[4].date = new Date().toLocaleString('en-NG');
    order.trackingTimeline[4].note = 'Secret key verified! Escrow funds moved to Shop Available Balance.';
  }

  saveMarketOrders(orders);

  if (typeof window !== 'undefined') {
    (window as any).appState = (window as any).appState || {};
    (window as any).appState.merchantData = (window as any).appState.merchantData || {};
    (window as any).appState.merchantData.pendingBalance = newPending;
    (window as any).appState.merchantData.availableBalance = newAvailable;
  }

  window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
  window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_orders' }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_merchants' }));

  return {
    success: true,
    message: `Secret Key Verified! ₦${amountToRelease.toLocaleString()} moved to your Shop Available Balance`,
    order,
    newBalance: newAvailable,
  };
};

/**
 * Customer reports dispute if item is not delivered within 48h
 */
export const disputeEscrowOrder = (
  orderId: string,
  reason: string
): { success: boolean; message: string } => {
  const orders = getMarketOrders();
  const orderIdx = orders.findIndex((o) => o.id === orderId);
  if (orderIdx === -1) return { success: false, message: 'Order not found' };

  orders[orderIdx].escrowStatus = 'disputed';
  orders[orderIdx].disputeReason = reason;
  orders[orderIdx].disputeDate = new Date().toISOString();
  saveMarketOrders(orders);

  return {
    success: true,
    message: 'Dispute submitted. Naznet Admin is investigating. Your escrow funds remain safe and protected.',
  };
};

/**
 * Merchant withdraws from Available Balance to bank
 */
export const withdrawMerchantBalance = (
  merchantId: string,
  amount: number,
  bankName: string,
  accountNumber: string
): { success: boolean; message: string; newBalance?: number } => {
  const merchants = getMerchants();
  const idx = merchants.findIndex((m) => m.id === merchantId);
  if (idx === -1) return { success: false, message: 'Merchant not found.' };

  const m = merchants[idx];
  if (amount <= 0 || amount > m.availableBalance) {
    return { success: false, message: `Insufficient available balance. You have ₦${m.availableBalance.toLocaleString()}.` };
  }

  m.availableBalance -= amount;
  saveMerchants(merchants);
  return {
    success: true,
    message: `Withdrawal of ₦${amount.toLocaleString()} to ${bankName} (${accountNumber}) initiated successfully!`,
    newBalance: m.availableBalance,
  };
};

/**
 * Claim Shop Earnings to Main Wallet (Stage C)
 */
export const withdrawShopToMain = (
  merchantId: string,
  amount: number
): { success: boolean; message: string; newBalance?: number; newShopAvailable?: number } => {
  const merchants = getMerchants();
  const merchIdx = merchants.findIndex((m) => m.id === merchantId);

  if (merchIdx === -1) {
    return { success: false, message: 'Merchant shop not found.' };
  }

  const merchant = merchants[merchIdx];
  const currentAvailable = Number(merchant.availableBalance || 0);

  if (amount <= 0) {
    return { success: false, message: 'Please enter a valid amount greater than 0.' };
  }

  if (amount > currentAvailable) {
    return {
      success: false,
      message: `Cannot claim more than your Available Balance (₦${currentAvailable.toLocaleString()}).`,
    };
  }

  // 1. Deduct claimed amount from Merchant Shop Available Balance
  merchant.availableBalance = Math.max(0, currentAvailable - amount);
  saveMerchants(merchants);

  // 2. Credit claimed amount to user's Home Main Wallet
  const current = getCurrentNaznetUser();
  const updatedUser = creditUserBalance(current.phone || current.accountNumber, amount);
  const newHomeBalance = updatedUser ? updatedUser.balance : current.balance + amount;

  // 3. Record in Naznet Transaction History
  saveTransaction({
    id: `TX-CLAIM-${Date.now()}`,
    type: 'deposit',
    title: 'Shop Claim to Main Wallet',
    service: 'Naznet Market Earnings',
    amount: amount,
    date: new Date().toLocaleString('en-NG'),
    status: 'successful',
    category: 'transfer',
    details: `Claimed ₦${amount.toLocaleString()} from Shop Available Balance to Main Wallet`,
    userId: current.phone,
  });

  if (typeof window !== 'undefined') {
    (window as any).appState = (window as any).appState || {};
    if (updatedUser) {
      (window as any).appState.currentUser = updatedUser;
      (window as any).appState.loggedInUser = updatedUser;
    }
    (window as any).appState.merchantData = (window as any).appState.merchantData || {};
    (window as any).appState.merchantData.availableBalance = merchant.availableBalance;
    (window as any).appState.merchantData.pendingBalance = merchant.pendingBalance || 0;
  }

  window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: updatedUser }));
  window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
  window.dispatchEvent(new StorageEvent('storage', { key: 'currentUser' }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_merchants' }));

  return {
    success: true,
    message: `₦${amount.toLocaleString()} claimed! Your Main Balance is now ₦${newHomeBalance.toLocaleString()}`,
    newBalance: newHomeBalance,
    newShopAvailable: merchant.availableBalance,
  };
};

// ------------------------------------------
// INVENTORY & PRODUCT MANAGEMENT
// ------------------------------------------

export const getMarketInventory = (): MarketProduct[] => {
  try {
    const raw = localStorage.getItem('naznet_market_inventory');
    let inventory: MarketProduct[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(inventory)) {
      inventory = [];
    }

    // Filter out old demo products (Getzner, Bajaj, Onga, Spag, Teapot, etc.)
    const demoKeywords = ['getzner', 'shadda kaftan', 'bajaj re', 'onga cube', 'golden spaghetti', 'teapot 25f', 'felicity solar'];
    inventory = inventory.filter((p) => {
      if (!p || !p.name) return false;
      const lowerName = p.name.toLowerCase();
      const pId = String(p.id || '');
      if (pId.startsWith('MK-TEA') || pId.startsWith('MK-ONGA') || pId.startsWith('MK-SPAG') || pId.startsWith('MK-101') || pId.startsWith('MK-201') || pId.startsWith('MK-301') || pId.startsWith('MK-401') || pId.startsWith('MK-501') || pId.startsWith('MK-601') || pId.startsWith('MK-701') || pId.startsWith('MK-801')) {
        return false;
      }
      return !demoKeywords.some((k) => lowerName.includes(k));
    });

    // Also merge real products saved in naznet_supabase_products
    const supabaseProdsRaw = localStorage.getItem('naznet_supabase_products');
    if (supabaseProdsRaw) {
      try {
        const parsedSupabaseProds: any[] = JSON.parse(supabaseProdsRaw);
        if (Array.isArray(parsedSupabaseProds)) {
          parsedSupabaseProds.forEach((sp) => {
            if (sp && sp.name && (sp.status === 'active' || sp.is_visible !== false)) {
              const alreadyExists = inventory.some((p) => String(p.id) === String(sp.id));
              if (!alreadyExists) {
                inventory.unshift({
                  id: sp.id || `prod_${Date.now()}`,
                  name: sp.name,
                  category: sp.category || 'General Merchandise',
                  cost: sp.price ? Math.round(Number(sp.price) * 0.8) : 0,
                  price: Number(sp.price) || 0,
                  discount: 0,
                  finalPrice: Number(sp.price) || 0,
                  stock: Number(sp.stock) || 10,
                  sold: 0,
                  rating: 5.0,
                  images: sp.image_url ? [sp.image_url] : ['https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=800&auto=format&fit=crop&q=80'],
                  description: sp.description || `${sp.name} available on Naznet Market.`,
                  status: 'active',
                  createdAt: sp.created_at || new Date().toISOString(),
                  merchantId: sp.shop_id || 'merchant',
                  merchantShopName: sp.shop_name || 'Naznet Verified Store',
                  merchantLocation: sp.location || 'Abuja, Nigeria',
                  merchantPhone: sp.phone || '',
                  pickupAddress: sp.address || sp.location || 'Shop Pickup',
                });
              }
            }
          });
        }
      } catch {}
    }

    return inventory.map((item) => ({
      ...item,
      category: normalizeMarketCategory(item.category, item.name),
    }));
  } catch {
    return [];
  }
};

export const saveMarketInventory = (items: MarketProduct[]): void => {
  try {
    localStorage.setItem('naznet_market_inventory', JSON.stringify(items));
    syncAppState();
    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_inventory' }));
  } catch (err) {
    console.error('Failed to save market inventory:', err);
  }
};

export const addMerchantProduct = (product: Omit<MarketProduct, 'id' | 'createdAt' | 'status' | 'sold'>): MarketProduct => {
  const inventory = getMarketInventory();
  const newProduct: MarketProduct = {
    ...product,
    id: `MK-${Date.now().toString().slice(-4)}`,
    sold: 0,
    status: 'active',
    createdAt: new Date().toISOString(),
  };

  saveMarketInventory([newProduct, ...inventory]);
  return newProduct;
};

export const updateMerchantProduct = (id: string | number, updates: Partial<MarketProduct>): void => {
  const inventory = getMarketInventory();
  const updated = inventory.map((p) => (String(p.id) === String(id) ? { ...p, ...updates } : p));
  saveMarketInventory(updated);
};

export const deleteMerchantProduct = (id: string | number): void => {
  const inventory = getMarketInventory();
  saveMarketInventory(inventory.filter((p) => String(p.id) !== String(id)));
};

// ------------------------------------------
// CART & WISHLIST STORAGE (PER-USER ISOLATED)
// ------------------------------------------

export const getCartStorageKey = (userId?: string | number): string => {
  if (userId) return `naznet_market_cart_${userId}`;
  try {
    const user = getCurrentNaznetUser();
    const id = user?.phone || user?.id || user?.accountNumber;
    return id ? `naznet_market_cart_${id}` : 'naznet_market_cart_guest';
  } catch {
    return 'naznet_market_cart_guest';
  }
};

export const getMarketCart = (userId?: string | number): MarketCartItem[] => {
  try {
    const key = getCartStorageKey(userId);
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
    return [];
  } catch {
    return [];
  }
};

export const saveMarketCart = (cart: MarketCartItem[], userId?: string | number): void => {
  try {
    const key = getCartStorageKey(userId);
    localStorage.setItem(key, JSON.stringify(cart));
    // Also sync to global key for backwards-compatibility
    localStorage.setItem('naznet_market_cart', JSON.stringify(cart));
    window.dispatchEvent(new CustomEvent('naznet_market_cart_updated', { detail: { cart, key } }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
  } catch (err) {
    console.error('Failed to save market cart:', err);
  }
};

export const addToMarketCart = (
  product: MarketProduct,
  quantity: number = 1,
  selectedVariation?: string,
  userId?: string | number,
  overrideProductType?: string,
  overrideBagWeight?: string
): void => {
  const cart = getMarketCart(userId);
  const existing = cart.find(
    (item) =>
      String(item.productId) === String(product.id) &&
      (!selectedVariation || item.selectedVariation === selectedVariation)
  );
  const resolvedProductType = overrideProductType || product.productType || undefined;
  const resolvedBagWeight =
    resolvedProductType === 'Bag'
      ? overrideBagWeight || product.bagWeight || undefined
      : undefined;
  const resolvedJerrycanSize =
    resolvedProductType === 'Plastic Jerrycan' ? product.jerrycanSize || undefined : undefined;

  if (existing) {
    const updated = cart.map((item) =>
      String(item.productId) === String(product.id) &&
      (!selectedVariation || item.selectedVariation === selectedVariation)
        ? {
            ...item,
            quantity: item.quantity + quantity,
            productType: resolvedProductType || item.productType,
            bagWeight: resolvedBagWeight ?? item.bagWeight,
            jerrycanSize: resolvedJerrycanSize ?? item.jerrycanSize,
            locationState: product.locationState || product.shopState || item.locationState,
            sellingLocation: product.sellingLocation || item.sellingLocation,
          }
        : item
    );
    saveMarketCart(updated, userId);
  } else {
    const newItem: MarketCartItem = {
      productId: product.id,
      name: product.name,
      price: product.finalPrice,
      image: product.images[0] || '',
      quantity,
      category: product.category,
      stock: product.stock,
      userId: userId || getCurrentNaznetUser()?.phone,
      merchantId: product.merchantId,
      sellerOwnerId: product.sellerOwnerId,
      merchantShopName: product.merchantShopName,
      merchantLocation: product.merchantLocation,
      locationState: product.locationState || product.shopState,
      sellingLocation: product.sellingLocation,
      pickupAddress: product.pickupAddress,
      selectedVariation,
      productType: resolvedProductType,
      bagWeight: resolvedBagWeight,
      jerrycanSize: resolvedJerrycanSize,
    };
    saveMarketCart([...cart, newItem], userId);
  }
};

export const updateMarketCartProductType = (
  productId: string | number,
  productType: string,
  bagWeight?: string,
  userId?: string | number
): void => {
  const cart = getMarketCart(userId);
  saveMarketCart(
    cart.map((item) =>
      String(item.productId) === String(productId)
        ? {
            ...item,
            productType,
            bagWeight: productType === 'Bag' ? bagWeight || item.bagWeight || '50kg' : undefined,
          }
        : item
    ),
    userId
  );
};

export const updateMarketCartQty = (productId: string | number, quantity: number, userId?: string | number): void => {
  const cart = getMarketCart(userId);
  if (quantity <= 0) {
    saveMarketCart(cart.filter((item) => String(item.productId) !== String(productId)), userId);
  } else {
    saveMarketCart(
      cart.map((item) =>
        String(item.productId) === String(productId) ? { ...item, quantity } : item
      ),
      userId
    );
  }
};

export const removeFromMarketCart = (productId: string | number, userId?: string | number): void => {
  const cart = getMarketCart(userId);
  saveMarketCart(cart.filter((item) => String(item.productId) !== String(productId)), userId);
};

export const clearMarketCart = (
  userId?: string | number,
  extraUserIds?: Array<string | number | null | undefined>
): void => {
  try {
    const keysToClear = new Set<string>([
      'naznet_market_cart',
      'naznet_market_cart_guest',
      getCartStorageKey(userId),
      getCartStorageKey(),
    ]);

    try {
      const user = getCurrentNaznetUser();
      if (user?.phone) keysToClear.add(`naznet_market_cart_${user.phone}`);
      if (user?.id) keysToClear.add(`naznet_market_cart_${user.id}`);
      if (user?.accountNumber) keysToClear.add(`naznet_market_cart_${user.accountNumber}`);
    } catch {}

    if (Array.isArray(extraUserIds)) {
      for (const rawId of extraUserIds) {
        const cleaned = rawId !== undefined && rawId !== null ? String(rawId).trim() : '';
        if (cleaned) {
          keysToClear.add(`naznet_market_cart_${cleaned}`);
        }
      }
    }

    keysToClear.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {}
    });

    if (typeof window !== 'undefined' && (window as any).appState && Array.isArray((window as any).appState.cart)) {
      (window as any).appState.cart = [];
    }

    const primaryKey = getCartStorageKey(userId);
    window.dispatchEvent(new CustomEvent('naznet_market_cart_updated', { detail: { cart: [], key: primaryKey } }));
    window.dispatchEvent(new StorageEvent('storage', { key: primaryKey }));
  } catch {}
};

/**
 * Checks whether the current user is authorized to view an order's secret key.
 * ONLY the buyer (currentUser.id === order.buyer_id) may view it. Sellers CANNOT view the key directly.
 */
export const canUserViewSecretKey = (order: MarketOrder, currentUser?: NaznetUserV3 | null): boolean => {
  if (!currentUser || !order) return false;
  const userId = String(currentUser.id || '').trim();
  if (!userId || userId === 'guest') return false;

  const userPhone = (currentUser.phone || '').replace(/\D/g, '');

  // If user is the seller of this order, they MUST ask the buyer for the Secret Key
  if (
    (order.sellerId && String(order.sellerId) === userId) ||
    (order.merchantId && String(order.merchantId) === userId) ||
    (order.merchantId && currentUser.merchantId && order.merchantId === currentUser.merchantId) ||
    (order.merchantPhone && userPhone && (order.merchantPhone || '').replace(/\D/g, '') === userPhone)
  ) {
    return false;
  }

  // Strictly match buyer_id / user_id / customer_id
  if (order.buyerId && String(order.buyerId) === userId) return true;
  if (order.userId && String(order.userId) === userId) return true;
  if (order.customerId && String(order.customerId) === userId) return true;
  if (order.customerUserId && String(order.customerUserId) === userId) return true;

  return false;
};

/**
 * Audit log when a buyer views their secret key
 */
export const logSecretKeyView = (orderId: string, currentUser?: NaznetUserV3 | null): void => {
  try {
    const orders = getMarketOrders();
    const idx = orders.findIndex((o) => o.id === orderId);
    if (idx !== -1) {
      const order = orders[idx];
      order.keyViewLogs = order.keyViewLogs || [];
      order.keyViewLogs.push({
        viewedAt: new Date().toISOString(),
        viewerName: currentUser?.name || currentUser?.fullName || 'Customer',
        viewerId: String(currentUser?.id || currentUser?.phone || 'unknown'),
      });
      saveMarketOrders(orders);
    }
  } catch (err) {
    console.error('Failed to log secret key view:', err);
  }
};

// ------------------------------------------
// WISHLIST STORAGE (PER-USER ISOLATED)
// ------------------------------------------

export interface WishlistItem {
  userId: string;
  productId: string | number;
  savedAt: string;
}

export const getWishlistStorageKey = (userId?: string | number): string => {
  if (userId) return `naznet_wishlist_${userId}`;
  try {
    const user = getCurrentNaznetUser();
    const id = user?.phone || user?.id || user?.accountNumber;
    return id ? `naznet_wishlist_${id}` : 'naznet_wishlist_guest';
  } catch {
    return 'naznet_wishlist_guest';
  }
};

export const getAllWishlistEntries = (): WishlistItem[] => {
  try {
    const raw = localStorage.getItem('naznet_all_wishlists');
    if (raw) return JSON.parse(raw);
    return [];
  } catch {
    return [];
  }
};

export const saveAllWishlistEntries = (entries: WishlistItem[]): void => {
  try {
    localStorage.setItem('naznet_all_wishlists', JSON.stringify(entries));
    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.wishlist = entries;
    }
  } catch {}
};

export const getMarketWishlist = (userId?: string | number): (string | number)[] => {
  try {
    // Purge legacy global unisolated wishlist if present
    if (typeof window !== 'undefined' && localStorage.getItem('naznet_market_wishlist')) {
      localStorage.removeItem('naznet_market_wishlist');
    }

    const user = getCurrentNaznetUser();
    const resolvedId = String(userId || user?.phone || user?.id || user?.accountNumber || '');
    if (!resolvedId) return [];

    const key = `naznet_wishlist_${resolvedId}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }

    // Also check all entries by userId
    const all = getAllWishlistEntries();
    const userEntries = all.filter(
      (w) => String(w.userId) === resolvedId || (user?.phone && String(w.userId) === user.phone)
    );
    if (userEntries.length > 0) {
      const ids = userEntries.map((w) => w.productId);
      localStorage.setItem(key, JSON.stringify(ids));
      return ids;
    }

    return [];
  } catch {
    return [];
  }
};

export const toggleMarketWishlist = (
  productId: string | number,
  userId?: string | number
): boolean => {
  const user = getCurrentNaznetUser();
  const resolvedId = String(userId || user?.phone || user?.id || user?.accountNumber || 'guest');
  const key = `naznet_wishlist_${resolvedId}`;

  const currentList = getMarketWishlist(resolvedId);
  const exists = currentList.some((id) => String(id) === String(productId));

  let updatedList: (string | number)[];
  let allEntries = getAllWishlistEntries();

  if (exists) {
    // Remove ONLY where userId matches AND productId matches
    updatedList = currentList.filter((id) => String(id) !== String(productId));
    allEntries = allEntries.filter(
      (w) => !(String(w.userId) === resolvedId && String(w.productId) === String(productId))
    );
  } else {
    // Add to this user's wishlist
    updatedList = [...currentList, productId];
    allEntries.push({
      userId: resolvedId,
      productId,
      savedAt: new Date().toISOString(),
    });
  }

  try {
    localStorage.setItem(key, JSON.stringify(updatedList));
    saveAllWishlistEntries(allEntries);

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.wishlist = allEntries;
      (window as any).appState.myWishlist = updatedList;
    }

    // Sync to Supabase wishlist table
    try {
      const resolvedUuid =
        user?.id && String(user.id).includes('-') ? String(user.id) : null;
      if (resolvedUuid) {
        if (exists) {
          supabase
            .from('wishlist')
            .delete()
            .eq('user_id', resolvedUuid)
            .eq('product_id', String(productId))
            .then();
        } else {
          supabase
            .from('wishlist')
            .insert({
              user_id: resolvedUuid,
              product_id: String(productId),
            })
            .then();
        }
      }
    } catch (sErr) {
      console.warn('Supabase wishlist sync note:', sErr);
    }

    window.dispatchEvent(
      new CustomEvent('naznet_market_wishlist_updated', {
        detail: { userId: resolvedId, wishlist: updatedList, productId, added: !exists },
      })
    );
    window.dispatchEvent(new StorageEvent('storage', { key }));
  } catch (err) {
    console.error('Failed to toggle wishlist:', err);
  }

  return !exists;
};

export const isInMarketWishlist = (
  productId: string | number,
  userId?: string | number
): boolean => {
  const list = getMarketWishlist(userId);
  return list.some((id) => String(id) === String(productId));
};

export const clearMarketWishlist = (userId?: string | number): void => {
  try {
    const user = getCurrentNaznetUser();
    const resolvedId = String(userId || user?.phone || user?.id || user?.accountNumber || 'guest');
    const key = `naznet_wishlist_${resolvedId}`;
    localStorage.removeItem(key);

    let allEntries = getAllWishlistEntries();
    allEntries = allEntries.filter((w) => String(w.userId) !== resolvedId);
    saveAllWishlistEntries(allEntries);

    window.dispatchEvent(
      new CustomEvent('naznet_market_wishlist_updated', {
        detail: { userId: resolvedId, wishlist: [] },
      })
    );
  } catch {}
};

// ------------------------------------------
// REVIEWS & SETTINGS
// ------------------------------------------

export const getMarketReviews = (): MarketReview[] => {
  try {
    const raw = localStorage.getItem('naznet_market_reviews');
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_MARKET_REVIEWS;
  } catch {
    return INITIAL_MARKET_REVIEWS;
  }
};

export const saveMarketReviews = (reviews: MarketReview[]): void => {
  try {
    localStorage.setItem('naznet_market_reviews', JSON.stringify(reviews));
    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
  } catch (err) {
    console.error('Failed to save market reviews:', err);
  }
};

export const getMarketSettings = (): MarketSettings => {
  try {
    const raw = localStorage.getItem('naznet_market_settings');
    return raw ? JSON.parse(raw) : DEFAULT_MARKET_SETTINGS;
  } catch {
    return DEFAULT_MARKET_SETTINGS;
  }
};

export const saveMarketSettings = (settings: MarketSettings): void => {
  try {
    localStorage.setItem('naznet_market_settings', JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
  } catch (err) {
    console.error('Failed to save market settings:', err);
  }
};

export const getMarketDeliveryFees = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem('naznet_market_delivery_fees');
    let fees: Record<string, number> = { ...INITIAL_STATE_DELIVERY_FEES };
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        fees = { ...fees, ...parsed };
      }
    } else {
      const settingsRaw = localStorage.getItem('naznet_market_settings');
      if (settingsRaw) {
        const parsedSettings = JSON.parse(settingsRaw);
        if (parsedSettings?.stateDeliveryFees) {
          fees = { ...fees, ...parsedSettings.stateDeliveryFees };
        }
      }
    }

    NIGERIAN_STATES.forEach((st) => {
      if (fees[st] === undefined || isNaN(Number(fees[st]))) {
        fees[st] = INITIAL_STATE_DELIVERY_FEES[st] || 3500;
      }
    });

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.marketDeliveryFees = fees;
    }

    return fees;
  } catch {
    return { ...INITIAL_STATE_DELIVERY_FEES };
  }
};

export const saveMarketDeliveryFees = (fees: Record<string, number>): void => {
  try {
    const cleanedFees: Record<string, number> = {};
    NIGERIAN_STATES.forEach((st) => {
      cleanedFees[st] = Number(fees[st]) > 0 ? Number(fees[st]) : 3500;
    });

    localStorage.setItem('naznet_market_delivery_fees', JSON.stringify(cleanedFees));

    const settings = getMarketSettings();
    settings.stateDeliveryFees = cleanedFees;
    localStorage.setItem('naznet_market_settings', JSON.stringify(settings));

    if (typeof window !== 'undefined') {
      (window as any).appState = (window as any).appState || {};
      (window as any).appState.marketDeliveryFees = cleanedFees;
    }

    window.dispatchEvent(new CustomEvent('naznet_market_updated'));
    window.dispatchEvent(new CustomEvent('naznet_market_fees_updated', { detail: cleanedFees }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_market_delivery_fees' }));
  } catch (err) {
    console.error('Failed to save market delivery fees:', err);
  }
};

export const resetMarketDeliveryFees = (): Record<string, number> => {
  saveMarketDeliveryFees(INITIAL_STATE_DELIVERY_FEES);
  return { ...INITIAL_STATE_DELIVERY_FEES };
};

export const getStateDeliveryFee = (stateName: string): number => {
  const fees = getMarketDeliveryFees();
  if (stateName && fees[stateName] !== undefined && Number(fees[stateName]) > 0) {
    return Number(fees[stateName]);
  }
  return 3500;
};

// Initialize window.appState
syncAppState();
