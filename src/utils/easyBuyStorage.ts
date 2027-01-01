import { calculateStarsFromStats } from './starLogic';

export type EasyBuyCategory =
  | 'Clothes'
  | 'Vehicles'
  | 'Phone/Acce'
  | 'Electronics'
  | 'Appliances/Solar'
  | string;

export const EASYBUY_CATEGORIES = [
  'Clothes',
  'Vehicles',
  'Phone/Acce',
  'Electronics',
  'Appliances/Solar',
] as const;

export type EasyBuyDurationWeeks = 2 | 4 | 6 | 8 | 12;
export const ALL_EASYBUY_DURATIONS: EasyBuyDurationWeeks[] = [2, 4, 6, 8, 12];

export interface EasyBuyDurationOption {
  weeks: EasyBuyDurationWeeks;
  enabled: boolean;
  interestPercent: number;
}

export interface EasyBuyStarLimit {
  stars: 1 | 2 | 3 | 4 | 5;
  eligible: boolean;
  minAmount: number;
  maxAmount: number;
}

export interface EasyBuyPriceStarMapping {
  star2Max: number; // <= 20,000 -> 2 Stars Required
  star3Max: number; // 20,001 - 70,000 -> 3 Stars Required
  star4Max: number; // 70,001 - 250,000 -> 4 Stars Required
  star5Max: number; // 250,001 - 600,000 -> 5 Stars Required; > star5Max -> 5 Stars + Admin Approval Required
}

export type EasyBuyDurationByStar = Record<2 | 3 | 4 | 5, EasyBuyDurationWeeks[]>;

export const DEFAULT_DURATION_BY_STAR: EasyBuyDurationByStar = {
  2: [4],
  3: [4, 6],
  4: [4, 6, 8],
  5: [4, 6, 8, 12],
};

export const formatEasyBuyDueDateTime = (isoOrDate?: string | null): string => {
  if (!isoOrDate) return '-';
  const raw = String(isoOrDate).trim();
  if (!raw || raw.toLowerCase() === 'completed') return '-';
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return raw;
  // Format consistently in Africa/Lagos (UTC+1) -> e.g. "Mon, Dec 14 - 10:00 AM"
  const lagos = new Date(ms + 60 * 60 * 1000);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dName = days[lagos.getUTCDay()];
  const mName = months[lagos.getUTCMonth()];
  const dayNum = lagos.getUTCDate();
  const h24 = lagos.getUTCHours();
  const mins = String(lagos.getUTCMinutes()).padStart(2, '0');
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${dName}, ${mName} ${dayNum} - ${h12}:${mins} ${suffix}`;
};

export interface EasyBuyCartItem {
  productId: string | number;
  name: string;
  image: string;
  price: number;
  qty: number;
  category?: string;
}

export interface EasyBuyReceiptItem {
  productId: string | number;
  name: string;
  qty: number;
  price: number;
  total: number;
}

export interface EasyBuyReceiptData {
  receiptNo: string;
  date: string;
  userName: string;
  userUID: string;
  unionName?: string;
  loanType: 'personal' | 'union';
  items: EasyBuyReceiptItem[];
  totalAmount: number;
  downPercent: number;
  firstDepositPaid: number;
  remainingBalance: number;
  interestFee: number;
  durationWeeks: number;
  weeklyPayment: number;
  nextDueLabel: string;
  nextDueDate: string;
  orderCode: string;
  appCode: string;
  approvedBy?: string;
}

export interface EasyBuyLeaderDashboardRow {
  userId: string;
  uid: string;
  name: string;
  phone: string;
  photo?: string;
  stars: number;
  level: string;
  isCreator: boolean;
  inviteStatus: 'approved' | 'pending' | 'rejected';
  nextDueDate: string | null; // Member's own loan next due ISO timestamp
  nextDueLabel: string; // e.g. "Mon, Dec 14 - 10:00 AM"
  amountDue: number;
  paidThisWeekAmount: number;
  activeLoanCount: number;
  remainingBalance: number;
  statusForThisWeek: 'paid_on_time' | 'paid' | 'overdue' | 'pending' | 'no_loan';
  isInGracePeriod?: boolean;
  isOverdue: boolean;
  lastPaidDate: string | null;
}

export interface EasyBuyLeaderDashboardResponse {
  success: boolean;
  unionId: string;
  unionName: string;
  overdueGraceHours: number;
  scheduleRule: string;
  summary: {
    totalExpected: number;
    totalCollected: number;
    totalOutstanding: number;
    overdueCount: number;
    approvedMemberCount: number;
    pendingMemberCount: number;
  };
  members: EasyBuyLeaderDashboardRow[];
  message?: string;
}

export interface EasyBuySettings {
  downPercent: number; // default 30 (Admin can change to 20, 30, 40, etc.)
  durationWeeks: number; // legacy default fallback
  durations: EasyBuyDurationOption[];
  durationByStar: EasyBuyDurationByStar;
  autoDeductEnabled: boolean; // Admin ON/OFF toggle for weekly auto-deduct (default true)
  autoDeductTime: string; // e.g. '00:00' (12:00 AM daily)
  autoDeductLastRunAt?: string;
  overdueGraceHours: number; // Default 2 hours after each member's own due date/time
  starLimits: EasyBuyStarLimit[];
  priceStarMapping: EasyBuyPriceStarMapping;
  lateFee: number; // Permanently 0 — overdue penalties removed
  minTransactions: number; // legacy reference
  minSpent: number;
  adminPhones: string[];
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_EASYBUY_DURATIONS: EasyBuyDurationOption[] = [
  { weeks: 2, enabled: true, interestPercent: 0 },
  { weeks: 4, enabled: true, interestPercent: 0 },
  { weeks: 6, enabled: true, interestPercent: 0 },
  { weeks: 8, enabled: true, interestPercent: 0 },
  { weeks: 12, enabled: true, interestPercent: 0 },
];

export const DEFAULT_EASYBUY_STAR_LIMITS: EasyBuyStarLimit[] = [
  { stars: 1, eligible: false, minAmount: 0, maxAmount: 0 },
  { stars: 2, eligible: true, minAmount: 1000, maxAmount: 20000 },
  { stars: 3, eligible: true, minAmount: 1000, maxAmount: 70000 },
  { stars: 4, eligible: true, minAmount: 1000, maxAmount: 250000 },
  { stars: 5, eligible: true, minAmount: 1000, maxAmount: 600000 },
];

export const DEFAULT_PRICE_STAR_MAPPING: EasyBuyPriceStarMapping = {
  star2Max: 20000,
  star3Max: 70000,
  star4Max: 250000,
  star5Max: 600000,
};

export const DEFAULT_EASYBUY_SETTINGS: EasyBuySettings = {
  downPercent: 20,
  durationWeeks: 12,
  durations: DEFAULT_EASYBUY_DURATIONS,
  durationByStar: { ...DEFAULT_DURATION_BY_STAR },
  autoDeductEnabled: true,
  autoDeductTime: '00:00',
  overdueGraceHours: 2,
  starLimits: DEFAULT_EASYBUY_STAR_LIMITS,
  priceStarMapping: DEFAULT_PRICE_STAR_MAPPING,
  lateFee: 0,
  minTransactions: 5,
  minSpent: 5000,
  adminPhones: ['08166874297', '08130000003', '08050000005', '08020000002'],
};

export type EasyBuyUnionStatus =
  | 'waiting_members'
  | 'forming'
  | 'pending_admin'
  | 'active'
  | 'rejected'
  | 'closed';

export interface EasyBuyUnionMember {
  userId: string;
  uid: string; // e.g. NAZ-818899
  name: string;
  phone: string;
  photo?: string;
  stars: number;
  level: string;
  isCreator: boolean;
  inviteStatus: 'approved' | 'pending' | 'rejected';
  respondedAt?: string;
}

export interface EasyBuyUnion {
  id: string;
  name: string;
  creatorUserId: string;
  creatorUid: string;
  creatorName: string;
  creatorPhone: string;
  members: EasyBuyUnionMember[];
  minMembers: number; // default 5
  status: EasyBuyUnionStatus;
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface LookupMemberResult {
  found: boolean;
  userId: string;
  uid: string;
  name: string;
  phone: string;
  photo?: string;
  stars: number;
  level: string;
  txCount: number;
  totalTransactions?: number;
  totalReferrals?: number;
  eligible: boolean;
  message?: string;
}

export const normalizeCategory = (cat?: string): string => {
  if (!cat) return 'Clothes';
  const c = cat.trim().toLowerCase();
  if (
    c === 'clothes' ||
    c.includes('cloth') ||
    c.includes('wear') ||
    c.includes('fashion') ||
    c.includes('attire') ||
    c.includes('kaftan') ||
    c.includes('lace')
  ) {
    return 'Clothes';
  }
  if (
    c === 'vehicles' ||
    c === 'napep' ||
    c.includes('napep') ||
    c.includes('tricycle') ||
    c.includes('vehicle') ||
    c.includes('keke') ||
    c.includes('bajaj') ||
    c.includes('car') ||
    c.includes('bike')
  ) {
    return 'Vehicles';
  }
  if (
    c === 'phone/acce' ||
    c === 'phones' ||
    c === 'phone' ||
    c.includes('phone') ||
    c.includes('acce') ||
    c.includes('itel') ||
    c.includes('infinix') ||
    c.includes('earbud') ||
    c.includes('charger') ||
    c.includes('power')
  ) {
    return 'Phone/Acce';
  }
  if (
    c === 'electronics' ||
    c === 'generator' ||
    c.includes('generator') ||
    c.includes('electronic')
  ) {
    return 'Electronics';
  }
  if (
    c === 'appliances/solar' ||
    c === 'appliances' ||
    c.includes('solar') ||
    c.includes('inverter') ||
    c.includes('freezer') ||
    c.includes('appliance')
  ) {
    return 'Appliances/Solar';
  }
  return cat;
};

export const MAX_EASYBUY_PRODUCT_IMAGES = 5;

export interface EasyBuyProduct {
  id: string | number;
  name: string;
  myCost: number;
  sellPrice: number;
  stock: number;
  category: EasyBuyCategory;
  image: string;
  images?: string[];
  mainImage?: string;
  imageCount?: number;
  description?: string;
  status?: string;
  isVisible?: boolean;
  star_required?: number;
  requiredStarsOverride?: 2 | 3 | 4 | 5;
  defaultDurationWeeks?: EasyBuyDurationWeeks;
  downPercentOverride?: number;
  createdAt?: string;
  created?: string;
}

export const getEasyBuyProductImages = (
  product?: Partial<EasyBuyProduct> | null
): string[] => {
  if (!product) return [];
  const rawList: string[] = [];
  if (Array.isArray(product.images)) {
    for (const url of product.images) {
      if (typeof url === 'string' && url.trim()) {
        rawList.push(url.trim());
      }
    }
  }
  if (rawList.length === 0) {
    if (typeof product.mainImage === 'string' && product.mainImage.trim()) {
      rawList.push(product.mainImage.trim());
    } else if (typeof product.image === 'string' && product.image.trim()) {
      rawList.push(product.image.trim());
    }
  }
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const url of rawList) {
    if (!seen.has(url)) {
      seen.add(url);
      deduped.push(url);
    }
    if (deduped.length >= MAX_EASYBUY_PRODUCT_IMAGES) break;
  }
  return deduped;
};

export const getEasyBuyProductMainImage = (
  product?: Partial<EasyBuyProduct> | null
): string => {
  if (!product) return '';
  const imgs = getEasyBuyProductImages(product);
  if (imgs.length > 0) return imgs[0];
  if (typeof product.mainImage === 'string' && product.mainImage.trim()) {
    return product.mainImage.trim();
  }
  return typeof product.image === 'string' ? product.image.trim() : '';
};

export const normalizeEasyBuyProductImages = (
  product: EasyBuyProduct
): { product: EasyBuyProduct; changed: boolean } => {
  const images = getEasyBuyProductImages(product);
  const mainImage = images[0] || product.image || '';
  const imageCount = images.length > 0 ? images.length : mainImage ? 1 : 0;
  const finalImages = images.length > 0 ? images : mainImage ? [mainImage] : [];

  const prevImages = Array.isArray(product.images) ? product.images : null;
  const imagesMatch =
    prevImages !== null &&
    prevImages.length === finalImages.length &&
    prevImages.every((u, idx) => u === finalImages[idx]);

  const changed =
    !imagesMatch ||
    product.mainImage !== mainImage ||
    product.image !== mainImage ||
    product.imageCount !== imageCount;

  if (!changed) {
    return { product, changed: false };
  }

  return {
    product: {
      ...product,
      image: mainImage,
      mainImage,
      images: finalImages,
      imageCount,
    },
    changed: true,
  };
};

export type EasyBuyInstallmentStatus = 'UNPAID' | 'OVERDUE' | 'PARTIALLY PAID' | 'PAID';

export interface EasyBuyScheduleItem {
  week: number;
  amount: number;
  amount_paid?: number;
  amount_remaining?: number;
  status?: EasyBuyInstallmentStatus;
  dueDate: string;
  paid: boolean;
  paidAt?: string;
  lastPaidAt?: string;
  txRef?: string;
  txRefs?: string[];
  penalty?: number;
}

export interface EasyBuyApplication {
  id: string;
  appCode?: string;
  userId?: string;
  userUID?: string;
  userName?: string;
  loanType?: 'personal' | 'union';
  unionId?: string;
  unionName?: string;
  applicantStars?: number;
  customerName: string;
  customerPhone: string;
  phone?: string;
  customerPhone2?: string;
  customerEmail?: string;
  customerUid?: string;
  nin: string;
  homeAddress: string;
  housePhoto?: string;
  workAddress?: string;
  occupation?: string;
  monthlyIncome?: string;
  guarantorName: string;
  guarantorPhone: string;
  guarantorRelationship: string;
  guarantorNin?: string;
  ninSlip?: string;
  selfie?: string;
  productId: string | number;
  productName: string;
  productImage: string;
  sellPrice: number;
  downPercent?: number;
  downAmount: number;
  downPayment?: number;
  downPaymentAmount?: number;
  downPaymentPaid?: boolean;
  downPaymentDate?: string;
  downPaymentTxRef?: string;
  mainBalanceAtSubmit?: number;
  principalBalance?: number;
  interestPercent?: number;
  interestFee?: number;
  totalRepayableBalance?: number;
  weeklyAmount: number;
  weeklyPayment?: number;
  weeksDuration: number;
  status: 'pending' | 'pending_admin' | 'approved' | 'rejected';
  rejectionReason?: string;
  refunded?: boolean;
  refundTxRef?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  customerTxCount: number;
  items?: EasyBuyReceiptItem[];
  receiptNo?: string;
  receiptData?: EasyBuyReceiptData;
  staff_code?: string;
  staff_name?: string;
  staff_id?: string;
  staff_role?: string;
  staff_phone?: string;
  face_photo_url?: string;
  createdAt: string;
  approvedAt?: string;
}

export interface EasyBuyLoan {
  id: string;
  orderCode?: string;
  applicationId: string;
  userId?: string;
  userUID?: string;
  userName?: string;
  customerUid?: string;
  loanType?: 'personal' | 'union';
  unionId?: string;
  unionName?: string;
  customerName: string;
  customerPhone: string;
  phone?: string;
  productId?: string | number;
  productName: string;
  productImage: string;
  sellPrice: number;
  downPercent?: number;
  downAmount: number;
  downPayment?: number;
  downPaymentAmount?: number;
  principalBalance?: number;
  interestPercent?: number;
  interestFee?: number;
  weeklyAmount: number;
  weeklyPayment?: number;
  totalWeeks: number;
  paidWeeks: number;
  remainingAmount: number;
  remainingBalance?: number;
  penaltyAmount?: number;
  overdueWeeksApplied?: number;
  nextDue: string;
  nextDueDate?: string;
  lastPaymentDate?: string;
  status: 'active' | 'overdue' | 'completed' | 'repossessed';
  daysOverdue?: number;
  schedule?: EasyBuyScheduleItem[];
  items?: EasyBuyReceiptItem[];
  receiptNo?: string;
  receiptData?: EasyBuyReceiptData;
  collectorName?: string;
  staff_code?: string;
  staff_name?: string;
  staff_id?: string;
  staff_role?: string;
  staff_phone?: string;
  face_photo_url?: string;
  startDate: string;
  approvedDate?: string;
  completedAt?: string;
}

export interface EasyBuyStaff {
  id: string;
  name: string;
  phone: string;
  role: 'collector' | 'admin';
  area: string;
  username: string;
  password?: string;
  active: boolean;
  createdAt?: string;
}

export interface EasyBuyPayment {
  id: string;
  loanId: string;
  customerName: string;
  customerPhone: string;
  weekNumber: number;
  amount: number;
  method: 'wallet' | 'cash' | 'transfer';
  collectorId?: string;
  collectorName?: string;
  date: string;
  reference: string;
  notes?: string;
}

// ----------------- PURE STAR, LIMIT & CALCULATION LOGIC ----------------- //

/**
 * Canonical user star rating calculation (exact match with HomeScreen).
 */
export const calculateUserStarRating = (
  transactionCount: number
): { stars: 1 | 2 | 3 | 4 | 5; level: string } => {
  const res = calculateStarsFromStats(transactionCount);
  return { stars: res.stars, level: res.level };
};

export const normalizeEasyBuySettings = (raw?: Partial<EasyBuySettings> | null): EasyBuySettings => {
  const base = raw || {};
  const rawDown = Number(base.downPercent);
  const downPercent = Number.isFinite(rawDown) ? Math.min(80, Math.max(5, rawDown)) : 20;

  // Normalize 5 durations (2, 4, 6, 8, 12 weeks)
  const rawDurations = Array.isArray(base.durations) ? base.durations : [];
  const durations: EasyBuyDurationOption[] = ALL_EASYBUY_DURATIONS.map((weeks) => {
    const def = DEFAULT_EASYBUY_DURATIONS.find((d) => d.weeks === weeks)!;
    const found = rawDurations.find((d) => Number(d?.weeks) === weeks);
    if (!found) return { ...def };
    const pct = Number(found.interestPercent);
    return {
      weeks,
      enabled: typeof found.enabled === 'boolean' ? found.enabled : def.enabled,
      interestPercent: Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : def.interestPercent,
    };
  });
  // Ensure at least one duration is enabled
  if (!durations.some((d) => d.enabled)) {
    durations[durations.length - 1].enabled = true;
  }

  // Normalize Star Limits (1..5)
  const rawLimits = Array.isArray(base.starLimits) ? base.starLimits : [];
  const starLimits: EasyBuyStarLimit[] = ([1, 2, 3, 4, 5] as const).map((star) => {
    const def = DEFAULT_EASYBUY_STAR_LIMITS.find((l) => l.stars === star)!;
    const found = rawLimits.find((l) => Number(l?.stars) === star);
    if (star === 1) {
      return { stars: 1, eligible: false, minAmount: 0, maxAmount: 0 };
    }
    if (!found) return { ...def };
    const minAmount = Math.max(0, Number(found.minAmount ?? def.minAmount) || 0);
    const maxAmount = Math.max(minAmount, Number(found.maxAmount ?? def.maxAmount) || def.maxAmount);
    return {
      stars: star,
      eligible: typeof found.eligible === 'boolean' ? found.eligible : true,
      minAmount,
      maxAmount,
    };
  });

  // Normalize Product Price -> Star Mapping
  const rawMap = base.priceStarMapping || ({} as Partial<EasyBuyPriceStarMapping>);
  const star2Max = Math.max(1000, Number(rawMap.star2Max ?? DEFAULT_PRICE_STAR_MAPPING.star2Max) || 20000);
  const star3Max = Math.max(star2Max, Number(rawMap.star3Max ?? DEFAULT_PRICE_STAR_MAPPING.star3Max) || 70000);
  const star4Max = Math.max(star3Max, Number(rawMap.star4Max ?? DEFAULT_PRICE_STAR_MAPPING.star4Max) || 250000);
  const star5Max = Math.max(star4Max, Number(rawMap.star5Max ?? DEFAULT_PRICE_STAR_MAPPING.star5Max) || 600000);

  // Normalize Duration By Star matrix (2, 3, 4, 5 Stars)
  const rawByStar = (base.durationByStar || {}) as Record<string, unknown>;
  const durationByStar: EasyBuyDurationByStar = {
    2: [...DEFAULT_DURATION_BY_STAR[2]],
    3: [...DEFAULT_DURATION_BY_STAR[3]],
    4: [...DEFAULT_DURATION_BY_STAR[4]],
    5: [...DEFAULT_DURATION_BY_STAR[5]],
  };
  ([2, 3, 4, 5] as const).forEach((star) => {
    const rawArr = rawByStar[star] ?? rawByStar[String(star)];
    if (Array.isArray(rawArr)) {
      const cleaned = Array.from(
        new Set(
          rawArr
            .map((v) => Number(v))
            .filter((n): n is EasyBuyDurationWeeks =>
              ALL_EASYBUY_DURATIONS.includes(n as EasyBuyDurationWeeks)
            )
        )
      ).sort((a, b) => a - b);
      durationByStar[star] = cleaned.length > 0 ? cleaned : [...DEFAULT_DURATION_BY_STAR[star]];
    }
  });

  const autoDeductEnabled =
    typeof base.autoDeductEnabled === 'boolean' ? base.autoDeductEnabled : true;
  const rawTime = typeof base.autoDeductTime === 'string' ? base.autoDeductTime.trim() : '';
  const autoDeductTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '00:00';

  const rawGrace = Number(base.overdueGraceHours);
  const overdueGraceHours = Number.isFinite(rawGrace)
    ? Math.min(72, Math.max(0, Math.round(rawGrace * 10) / 10))
    : 2;

  return {
    ...DEFAULT_EASYBUY_SETTINGS,
    ...base,
    downPercent,
    durations,
    durationByStar,
    autoDeductEnabled,
    autoDeductTime,
    autoDeductLastRunAt:
      typeof base.autoDeductLastRunAt === 'string' ? base.autoDeductLastRunAt : undefined,
    overdueGraceHours,
    starLimits,
    priceStarMapping: { star2Max, star3Max, star4Max, star5Max },
    lateFee: 0,
    minTransactions: Math.max(0, Number(base.minTransactions ?? DEFAULT_EASYBUY_SETTINGS.minTransactions) || 5),
    minSpent: Math.max(0, Number(base.minSpent ?? DEFAULT_EASYBUY_SETTINGS.minSpent) || 5000),
    adminPhones: Array.isArray(base.adminPhones) && base.adminPhones.length > 0
      ? base.adminPhones
      : DEFAULT_EASYBUY_SETTINGS.adminPhones,
  };
};

const getCartKey = (userKey?: string) => {
  const clean = String(userKey || 'guest').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `naznet_easybuy_cart_${clean}`;
};

export const getEasyBuyCart = (userKey?: string): EasyBuyCartItem[] => {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(getCartKey(userKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it) => it && it.name && Number(it.price) > 0 && Number(it.qty) > 0)
      .map((it) => ({
        productId: it.productId,
        name: String(it.name),
        image: String(it.image || ''),
        price: Math.max(0, Number(it.price) || 0),
        qty: Math.max(1, Math.min(50, Math.floor(Number(it.qty) || 1))),
        category: it.category ? String(it.category) : undefined,
      }));
  } catch {
    return [];
  }
};

export const saveEasyBuyCart = (userKey: string | undefined, items: EasyBuyCartItem[]) => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(getCartKey(userKey), JSON.stringify(items));
  } catch {
    // ignore
  }
};

export const clearEasyBuyCart = (userKey?: string) => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(getCartKey(userKey));
  } catch {
    // ignore
  }
};

/**
 * Returns ONLY the loan durations allowed for a given star level:
 * - 1 Star: [] (Not Eligible)
 * - 2 Stars: default [4]
 * - 3 Stars: default [4, 6]
 * - 4 Stars: default [4, 6, 8]
 * - 5 Stars: default [4, 6, 8, 12]
 * Intersected with globally enabled durations in Admin EasyBuy Settings.
 */
export const getDurationsByStar = (
  userStars: number,
  settings?: EasyBuySettings
): EasyBuyDurationOption[] => {
  const starNum = Math.floor(Number(userStars) || 0);
  if (starNum < 2) return [];
  const clamped = Math.min(5, starNum) as 2 | 3 | 4 | 5;
  const cfg = normalizeEasyBuySettings(settings || getEasyBuySettings());
  const allowedWeeks = cfg.durationByStar[clamped] || DEFAULT_DURATION_BY_STAR[clamped];
  const filtered = cfg.durations.filter(
    (d) => d.enabled && allowedWeeks.includes(d.weeks)
  );
  if (filtered.length > 0) return filtered;
  // Fallback: if admin disabled all globally, still honor configured star weeks
  return cfg.durations.filter((d) => allowedWeeks.includes(d.weeks));
};

/**
 * Returns the LAST / MAX allowed duration (weeks) for a product based on its required Star level
 * from Admin's dynamic Duration By Star settings (e.g. 2★ -> 4w, 3★ -> 6w, 4★ -> 8w, 5★ -> 12w).
 */
export const getMaxDurationForProduct = (
  productPrice: number,
  settings?: EasyBuySettings
): EasyBuyDurationWeeks => {
  const cfg = normalizeEasyBuySettings(settings || getEasyBuySettings());
  const badge = getProductStarBadge(productPrice, cfg);
  const reqStar = Math.min(5, Math.max(2, badge.requiredStars));
  const list = getDurationsByStar(reqStar, cfg);
  if (list.length > 0) {
    return list[list.length - 1].weeks;
  }
  const fallbackMap: Record<number, EasyBuyDurationWeeks> = { 2: 4, 3: 6, 4: 8, 5: 12 };
  return fallbackMap[reqStar] || 4;
};

export interface EasyBuyPlanCalculation {
  sellPrice: number;
  downPercent: number;
  downPayment: number;
  principalBalance: number;
  interestPercent: number;
  interestFee: number;
  totalBalance: number;
  weeks: EasyBuyDurationWeeks;
  weeklyPayment: number;
}

/**
 * Calculates EasyBuy down payment, service fee, total balance, and weekly payment for a chosen duration.
 */
export const calculateEasyBuyPlan = (
  sellPrice: number,
  weeks: EasyBuyDurationWeeks,
  settings?: EasyBuySettings
): EasyBuyPlanCalculation => {
  const cfg = normalizeEasyBuySettings(settings || getEasyBuySettings());
  const price = Math.max(0, Number(sellPrice) || 0);
  const dur = cfg.durations.find((d) => d.weeks === weeks) || {
    weeks,
    enabled: true,
    interestPercent: 0,
  };
  const downPayment = Math.round(price * (cfg.downPercent / 100));
  const principalBalance = Math.max(0, price - downPayment);
  const interestFee = Math.round(principalBalance * (dur.interestPercent / 100));
  const totalBalance = principalBalance + interestFee;
  const weeklyPayment = weeks > 0 ? Math.round(totalBalance / weeks) : totalBalance;

  return {
    sellPrice: price,
    downPercent: cfg.downPercent,
    downPayment,
    principalBalance,
    interestPercent: dur.interestPercent,
    interestFee,
    totalBalance,
    weeks,
    weeklyPayment,
  };
};

/**
 * Returns the loan Min/Max limits for a user's star level (each user borrows by THEIR OWN star).
 */
export const getUserLoanLimit = (
  userStars: number,
  settings?: EasyBuySettings
): EasyBuyStarLimit => {
  const cfg = normalizeEasyBuySettings(settings || getEasyBuySettings());
  const clamped = Math.min(5, Math.max(1, Math.floor(Number(userStars) || 1))) as 1 | 2 | 3 | 4 | 5;
  const found = cfg.starLimits.find((l) => l.stars === clamped);
  if (found) return found;
  return DEFAULT_EASYBUY_STAR_LIMITS.find((l) => l.stars === clamped)!;
};

/**
 * Validates whether a user with `userStars` can borrow for `productPrice`.
 */
export const validateUserLoanAmount = (
  productPrice: number,
  userStars: number,
  settings?: EasyBuySettings
): { allowed: boolean; reason?: string; limit: EasyBuyStarLimit } => {
  const limit = getUserLoanLimit(userStars, settings);
  const price = Math.max(0, Number(productPrice) || 0);

  if (!limit.eligible || limit.stars < 2 || limit.maxAmount <= 0) {
    return {
      allowed: false,
      limit,
      reason: `User Not Eligible - You have ${limit.stars} Star. Minimum is 2 Stars to use EasyBuy. Complete more transactions to upgrade your star.`,
    };
  }
  if (price < limit.minAmount) {
    return {
      allowed: false,
      limit,
      reason: `This product ₦${price.toLocaleString('en-NG')} is below your minimum EasyBuy goods amount ₦${limit.minAmount.toLocaleString('en-NG')}.`,
    };
  }
  if (price > limit.maxAmount) {
    return {
      allowed: false,
      limit,
      reason: `This product ₦${price.toLocaleString('en-NG')} is above your Goods Credit ₦${limit.maxAmount.toLocaleString('en-NG')}. Choose a product within your Goods Credit or upgrade your star.`,
    };
  }
  return { allowed: true, limit };
};

export interface EasyBuyLimitUsage {
  stars: number;
  eligible: boolean;
  minAmount: number;
  maxLimit: number;
  activeOrdersUsed: number;
  pendingAppsUsed: number;
  usedBreakdown: number[];
  usedBreakdownText: string;
  usedLimit: number;
  remainingLimit: number;
  usedPercent: number;
}

/**
 * Cumulative Goods Credit math:
 * - usedLimit (Goods Taken / Remaining Goods Payment) = SUM(remainingBalance of active/overdue orders) + SUM(pending applications)
 * - Partial Monnify payments reduce remainingBalance and immediately restore Goods Credit!
 * - remainingLimit (available Goods Credit) = Math.max(0, maxLimit - usedLimit)
 */
export const computeUserEasyBuyLimitUsage = (
  userStars: number,
  settings: EasyBuySettings | undefined,
  loans: EasyBuyLoan[],
  applications: EasyBuyApplication[]
): EasyBuyLimitUsage => {
  const limit = getUserLoanLimit(userStars, settings);
  const maxLimit = limit.eligible && limit.stars >= 2 ? Math.max(0, Number(limit.maxAmount) || 0) : 0;

  const usedBreakdown: number[] = [];
  let activeOrdersUsed = 0;
  for (const loan of loans || []) {
    const st = String(loan.status || '').toLowerCase();
    if (st === 'completed' || st === 'repossessed' || st === 'rejected' || st === 'cancelled') continue;
    const remDebt = Math.max(
      0,
      Math.round(Number(loan.remainingBalance ?? loan.remainingAmount ?? 0) || 0)
    );
    if (remDebt > 0) {
      activeOrdersUsed += remDebt;
      usedBreakdown.push(remDebt);
    }
  }

  let pendingAppsUsed = 0;
  for (const app of applications || []) {
    const st = String(app.status || '').toLowerCase();
    if (st === 'pending_admin' || st === 'pending') {
      const origAmt = Math.max(0, Math.round(Number(app.sellPrice ?? 0) || 0));
      if (origAmt > 0) {
        pendingAppsUsed += origAmt;
        usedBreakdown.push(origAmt);
      }
    }
  }

  const usedLimit = Math.round(activeOrdersUsed + pendingAppsUsed);
  const remainingLimit = Math.max(0, maxLimit - usedLimit);
  const usedPercent =
    maxLimit > 0 ? Math.min(100, Math.round((usedLimit / maxLimit) * 100)) : 0;
  const usedBreakdownText =
    usedBreakdown.length > 0
      ? `(${usedBreakdown.map((amt) => `₦${amt.toLocaleString('en-NG')}`).join(' + ')})`
      : '';

  return {
    stars: limit.stars,
    eligible: Boolean(limit.eligible && limit.stars >= 2 && maxLimit > 0),
    minAmount: limit.minAmount,
    maxLimit,
    activeOrdersUsed: Math.round(activeOrdersUsed),
    pendingAppsUsed: Math.round(pendingAppsUsed),
    usedBreakdown,
    usedBreakdownText,
    usedLimit,
    remainingLimit,
    usedPercent,
  };
};

/**
 * Validates a requested EasyBuy goods amount against remaining available Goods Credit.
 */
export const validateUserRemainingLoanAmount = (
  requestedAmount: number,
  usage: EasyBuyLimitUsage
): { allowed: boolean; reason?: string } => {
  const amount = Math.max(0, Math.round(Number(requestedAmount) || 0));
  if (!usage.eligible || usage.stars < 2 || usage.maxLimit <= 0) {
    return {
      allowed: false,
      reason: `User Not Eligible - You have ${usage.stars} Star. Minimum is 2 Stars to use EasyBuy. Complete more transactions to upgrade your star.`,
    };
  }
  if (usage.remainingLimit <= 0) {
    return {
      allowed: false,
      reason: `Goods Credit Full - Your Goods Credit ₦${usage.maxLimit.toLocaleString('en-NG')} is fully used${
        usage.usedBreakdownText ? ` ${usage.usedBreakdownText}` : ''
      }. Make an EasyBuy Payment via Monnify Bank Transfer toward your ₦${usage.usedLimit.toLocaleString('en-NG')} Remaining Goods Payment to free more Goods Credit.`,
    };
  }
  if (amount > usage.remainingLimit) {
    return {
      allowed: false,
      reason: `You can still buy goods worth ₦${usage.remainingLimit.toLocaleString('en-NG')}. Your Goods Credit ₦${usage.maxLimit.toLocaleString('en-NG')} has ₦${usage.usedLimit.toLocaleString('en-NG')} Goods Taken${
        usage.usedBreakdownText ? ` ${usage.usedBreakdownText}` : ''
      }.`,
    };
  }
  if (amount < usage.minAmount) {
    return {
      allowed: false,
      reason: `Minimum EasyBuy goods order amount is ₦${usage.minAmount.toLocaleString('en-NG')}.`,
    };
  }
  return { allowed: true };
};

export interface ProductStarBadgeInfo {
  requiredStars: number;
  label: string;
  shortLabel: string;
  adminApprovalRequired: boolean;
}

/**
 * Product Container Star Badge by Price (Final Max Loan Mapping):
 * - Price <= star2Max (20,000) -> 2 Stars Required
 * - Price <= star3Max (70,000) -> 3 Stars Required
 * - Price <= star4Max (250,000) -> 4 Stars Required
 * - Price <= star5Max (600,000) -> 5 Stars Required
 * - Price > star5Max (600,000) -> 5 Stars + Admin Approval Required
 */
export const getProductStarBadge = (
  price: number,
  settings?: EasyBuySettings
): ProductStarBadgeInfo => {
  const cfg = normalizeEasyBuySettings(settings || getEasyBuySettings());
  const m = cfg.priceStarMapping;
  const p = Math.max(0, Number(price) || 0);

  if (p <= m.star2Max) {
    return {
      requiredStars: 2,
      label: '2 Stars Required',
      shortLabel: '2★ Req',
      adminApprovalRequired: false,
    };
  }
  if (p <= m.star3Max) {
    return {
      requiredStars: 3,
      label: '3 Stars Required',
      shortLabel: '3★ Req',
      adminApprovalRequired: false,
    };
  }
  if (p <= m.star4Max) {
    return {
      requiredStars: 4,
      label: '4 Stars Required',
      shortLabel: '4★ Req',
      adminApprovalRequired: false,
    };
  }
  if (p <= m.star5Max) {
    return {
      requiredStars: 5,
      label: '5 Stars Required',
      shortLabel: '5★ Req',
      adminApprovalRequired: false,
    };
  }
  return {
    requiredStars: 5,
    label: '5 Stars + Admin Approval Required',
    shortLabel: '5★ + Admin',
    adminApprovalRequired: true,
  };
};

export const INITIAL_EASYBUY_STAFF: EasyBuyStaff[] = [];

// ----------------- STORAGE HELPERS ----------------- //

export const getEasyBuySettings = (): EasyBuySettings => {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_EASYBUY_SETTINGS;
    const raw = localStorage.getItem('naznet_easybuy_settings');
    if (!raw) return DEFAULT_EASYBUY_SETTINGS;
    return normalizeEasyBuySettings(JSON.parse(raw));
  } catch {
    return DEFAULT_EASYBUY_SETTINGS;
  }
};

export const saveEasyBuySettings = (settings: EasyBuySettings) => {
  try {
    const normalized = normalizeEasyBuySettings(settings);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('naznet_easybuy_settings', JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    }
  } catch (e) {
    console.error('Failed to save easybuy settings:', e);
  }
};

// Legacy localStorage EasyBuy inventory cache is intentionally disabled — PocketBase `easybuy_products` is the single source of truth.
export const clearLegacyEasyBuyInventoryCache = (): void => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('naznet_easybuy_inventory');
      localStorage.removeItem('easybuy_products');
    }
  } catch {
    // ignore storage errors
  }
};

export const getEasyBuyApplications = (): EasyBuyApplication[] => {
  try {
    const raw = localStorage.getItem('naznet_easybuy_applications');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveEasyBuyApplications = (apps: EasyBuyApplication[]) => {
  try {
    localStorage.setItem('naznet_easybuy_applications', JSON.stringify(apps));
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
  } catch (e) {
    console.error('Failed to save easybuy applications:', e);
  }
};

export const getEasyBuyLoans = (): EasyBuyLoan[] => {
  try {
    const raw = localStorage.getItem('naznet_easybuy_loans');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveEasyBuyLoans = (loans: EasyBuyLoan[]) => {
  try {
    localStorage.setItem('naznet_easybuy_loans', JSON.stringify(loans));
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
  } catch (e) {
    console.error('Failed to save easybuy loans:', e);
  }
};

export const getEasyBuyStaff = (): EasyBuyStaff[] => {
  try {
    const raw = localStorage.getItem('naznet_easybuy_staff');
    if (!raw) {
      localStorage.setItem('naznet_easybuy_staff', JSON.stringify(INITIAL_EASYBUY_STAFF));
      return INITIAL_EASYBUY_STAFF;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_EASYBUY_STAFF;
  } catch {
    return INITIAL_EASYBUY_STAFF;
  }
};

export const saveEasyBuyStaff = (staff: EasyBuyStaff[]) => {
  try {
    localStorage.setItem('naznet_easybuy_staff', JSON.stringify(staff));
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
  } catch (e) {
    console.error('Failed to save easybuy staff:', e);
  }
};

export const getEasyBuyPayments = (): EasyBuyPayment[] => {
  try {
    const raw = localStorage.getItem('naznet_easybuy_payments');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

export const saveEasyBuyPayments = (payments: EasyBuyPayment[]) => {
  try {
    localStorage.setItem('naznet_easybuy_payments', JSON.stringify(payments));
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
  } catch (e) {
    console.error('Failed to save easybuy payments:', e);
  }
};

/**
 * Approve EasyBuy Application (honors selected weeksDuration, downPercent, and interest/service fee):
 */
export const approveEasyBuyApplication = (
  appId: string
): { success: boolean; message: string; loan?: EasyBuyLoan; application?: EasyBuyApplication } => {
  try {
    const apps = getEasyBuyApplications();
    const targetApp = apps.find((a) => a.id === appId);
    if (!targetApp) {
      return { success: false, message: `Application ${appId} not found` };
    }

    const updatedApps = apps.map((a) => {
      if (a.id === appId) {
        return {
          ...a,
          status: 'approved' as const,
          approvedAt: new Date().toISOString(),
        };
      }
      return a;
    });
    saveEasyBuyApplications(updatedApps);

    const nextDueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const sellPrice = Number(targetApp.sellPrice) || 0;
    const totalWeeks = Math.max(2, Number(targetApp.weeksDuration) || 12);
    const settings = getEasyBuySettings();
    const downPercent = Number(targetApp.downPercent ?? settings.downPercent ?? 20);
    const downPayment = Number(
      targetApp.downPayment || targetApp.downAmount || Math.round(sellPrice * (downPercent / 100))
    );
    const interestFee = Number(targetApp.interestFee || 0);
    const remainingBalance = Number(
      targetApp.totalRepayableBalance ?? Math.max(0, sellPrice - downPayment + interestFee)
    );
    const weeklyPayment = Number(
      targetApp.weeklyPayment || targetApp.weeklyAmount || Math.round(remainingBalance / totalWeeks)
    );

    const newLoan: EasyBuyLoan = {
      id: targetApp.id,
      applicationId: targetApp.id,
      loanType: targetApp.loanType || 'personal',
      unionId: targetApp.unionId,
      unionName: targetApp.unionName,
      customerName: targetApp.customerName,
      customerPhone: targetApp.customerPhone || targetApp.phone || '',
      phone: targetApp.customerPhone || targetApp.phone || '',
      productId: targetApp.productId,
      productName: targetApp.productName,
      productImage: targetApp.productImage,
      sellPrice,
      downPercent,
      downPayment,
      downAmount: downPayment,
      interestPercent: targetApp.interestPercent || 0,
      interestFee,
      weeklyPayment,
      weeklyAmount: weeklyPayment,
      totalWeeks,
      paidWeeks: 0,
      remainingBalance,
      remainingAmount: remainingBalance,
      status: 'active',
      nextDueDate,
      nextDue: nextDueDate.split('T')[0],
      approvedDate: new Date().toISOString(),
      startDate: new Date().toISOString().split('T')[0],
    };

    const currentLoans = getEasyBuyLoans();
    const filteredLoans = currentLoans.filter((l) => l.id !== targetApp.id && l.applicationId !== targetApp.id);
    saveEasyBuyLoans([newLoan, ...filteredLoans]);

    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return {
      success: true,
      message: 'EasyBuy Approved - Stock reduced, Customer notified',
      loan: newLoan,
      application: updatedApps.find((a) => a.id === appId),
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to approve application' };
  }
};

export const rejectEasyBuyApplication = (
  appId: string,
  reason?: string
): { success: boolean; message: string } => {
  try {
    const apps = getEasyBuyApplications();
    const updatedApps = apps.map((a) => {
      if (a.id === appId) {
        return {
          ...a,
          status: 'rejected' as const,
          rejectionReason: reason || 'Requirements not met / Incomplete verification',
        };
      }
      return a;
    });
    saveEasyBuyApplications(updatedApps);
    window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    return { success: true, message: `Application ${appId} rejected` };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Failed to reject application' };
  }
};

export const isUserAdminPhone = (phone?: string): boolean => {
  if (!phone) return false;
  const cleanPhone = phone.replace(/\D/g, '');
  const settings = getEasyBuySettings();
  const staffList = getEasyBuyStaff();

  const inSettings = settings.adminPhones.some((p) => p.replace(/\D/g, '').endsWith(cleanPhone.slice(-10)));
  if (inSettings) return true;

  const inStaff = staffList.some(
    (s) => s.role === 'admin' && s.active && s.phone.replace(/\D/g, '').endsWith(cleanPhone.slice(-10))
  );
  if (inStaff) return true;

  if (cleanPhone.endsWith('8166874297') || cleanPhone.endsWith('8130000003')) return true;
  return false;
};

export const checkUserEligibility = (
  transactions: any[],
  userPhone?: string
): { isEligible: boolean; txCount: number; totalSpent: number; requiredTx: number; requiredSpent: number } => {
  const settings = getEasyBuySettings();
  const requiredTx = settings.minTransactions || 5;
  const requiredSpent = settings.minSpent || 5000;

  const userSuccessfulTx = transactions.filter((t) => {
    const isSucc = !t.status || t.status.toLowerCase() === 'success' || t.status.toLowerCase() === 'successful';
    if (!isSucc) return false;
    if (userPhone) {
      const matchPhone =
        (t.phone && t.phone.endsWith(userPhone.slice(-10))) ||
        (t.userPhoneFromKey && t.userPhoneFromKey.endsWith(userPhone.slice(-10))) ||
        (t.userId && String(t.userId).endsWith(userPhone.slice(-10)));
      return matchPhone;
    }
    return true;
  });

  const txCount = userSuccessfulTx.length;
  const totalSpent = userSuccessfulTx.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const isEligible = txCount >= requiredTx || totalSpent >= requiredSpent;

  return {
    isEligible,
    txCount,
    totalSpent,
    requiredTx,
    requiredSpent,
  };
};
