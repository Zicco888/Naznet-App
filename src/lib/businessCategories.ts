import { DirectoryCategory } from '../data/nigeriaDirectoryCatalog';
import { normalizeMarketCategory } from '../data/productCategories';
import { ScreenId } from '../types';

export type BusinessCategoryLabel = 'Market Shop' | 'Company' | 'Factory' | 'Farm';

export const BUSINESS_CATEGORY_OPTIONS: BusinessCategoryLabel[] = [
  'Market Shop',
  'Company',
  'Factory',
  'Farm',
];

export const SHOPS_BUSINESS_CATEGORY_SQL = `ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS business_category TEXT DEFAULT 'Market Shop';
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS cac_rc_number TEXT;
NOTIFY pgrst, 'reload schema';`;

export function normalizeBusinessCategory(raw?: string | null): BusinessCategoryLabel {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'company' || val.includes('company')) return 'Company';
  if (val === 'factory' || val.includes('factory')) return 'Factory';
  if (val === 'farm' || val.includes('farm')) return 'Farm';
  return 'Market Shop';
}

export function toDirectoryCategoryKey(raw?: string | null): DirectoryCategory {
  const normalized = normalizeBusinessCategory(raw);
  switch (normalized) {
    case 'Company':
      return 'company';
    case 'Factory':
      return 'factory';
    case 'Farm':
      return 'farm';
    default:
      return 'market';
  }
}

export function isCacRcRequiredForCategory(raw?: string | null): boolean {
  const normalized = normalizeBusinessCategory(raw);
  return normalized === 'Company' || normalized === 'Factory' || normalized === 'Farm';
}

export function getProfileScreenForCategory(raw?: string | null): ScreenId {
  const normalized = normalizeBusinessCategory(raw);
  switch (normalized) {
    case 'Company':
      return 'company_profile';
    case 'Factory':
      return 'factory_profile';
    case 'Farm':
      return 'farm_profile';
    default:
      return 'single_shop';
  }
}

/**
 * Formats an RC Number for bold display under CAC Certificate, e.g. "RC: 1823456".
 */
export function formatRcNumberDisplay(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (/^rc\s*[:\-]?\s*/i.test(clean)) {
    const num = clean.replace(/^rc\s*[:\-]?\s*/i, '').trim();
    return num ? `RC: ${num}` : '';
  }
  return `RC: ${clean}`;
}

export interface BusinessCategoryTheme {
  category: BusinessCategoryLabel;
  dirKey: DirectoryCategory;
  profileScreen: ScreenId;
  navLabel: string;
  dashboardHeaderLabel: string;
  shortNoun: string;
  ownerLabel: string;
  ownerBadge: string;
  logoLabel: string;
  cacSectionLabel: string;
  verifiedBadgeText: string;
  typeBadgeText: string;
  searchPlaceholder: string;
  productsHeadingSuffix: string;
  emptyProductsText: string;
  selfBlockLabel: string;
  // Exact theme gradients & borders per category
  topContainerGradient: string;
  topContainerBorder: string;
  dashboardHeaderGradient: string;
  ownerBorderClass: string;
  ownerBadgeBgClass: string;
  ownerLabelTextClass: string;
  logoBorderClass: string;
  logoLabelTextClass: string;
  badgePillClass: string;
  chipActiveClass: string;
  accentTextClass: string;
}

export const BUSINESS_CATEGORY_THEMES: Record<BusinessCategoryLabel, BusinessCategoryTheme> = {
  'Market Shop': {
    category: 'Market Shop',
    dirKey: 'market',
    profileScreen: 'single_shop',
    navLabel: 'My Shop',
    dashboardHeaderLabel: 'My Shop (Vendor)',
    shortNoun: 'Shop',
    ownerLabel: 'Shop Owner',
    ownerBadge: 'OWNER',
    logoLabel: 'Shop Logo',
    cacSectionLabel: 'CAC Certificate',
    verifiedBadgeText: 'Verified',
    typeBadgeText: 'Market Shop',
    searchPlaceholder: 'Search in this shop... e.g. Rice, Soap, Phone',
    productsHeadingSuffix: 'in this Shop',
    emptyProductsText: 'This shop has no products yet.',
    selfBlockLabel: 'This is Your Shop',
    topContainerGradient: 'bg-gradient-to-r from-[#FF7A00] to-[#FF9A3D]',
    topContainerBorder: 'border-[#FF9A3D]/60',
    dashboardHeaderGradient: 'bg-gradient-to-r from-[#AF2EBF] to-[#791ea8]',
    ownerBorderClass: 'border-[#FF7A00]',
    ownerBadgeBgClass: 'bg-[#FF7A00]',
    ownerLabelTextClass: 'text-amber-200',
    logoBorderClass: 'border-[#FFD700]',
    logoLabelTextClass: 'text-[#FFD700]',
    badgePillClass: 'bg-[#FF7A00] text-white border border-orange-300/40',
    chipActiveClass: 'bg-[#FF7A00] text-white shadow-sm shadow-orange-950/40',
    accentTextClass: 'text-[#FF7A00]',
  },
  Company: {
    category: 'Company',
    dirKey: 'company',
    profileScreen: 'company_profile',
    navLabel: 'My Company',
    dashboardHeaderLabel: 'My Company (Vendor)',
    shortNoun: 'Company',
    ownerLabel: 'Company Director',
    ownerBadge: 'OWNER',
    logoLabel: 'Company Logo',
    cacSectionLabel: 'CAC Certificate',
    verifiedBadgeText: 'Company - Verified',
    typeBadgeText: 'Company',
    searchPlaceholder: 'Search in this company... e.g. Wholesale, Bulk, Supply',
    productsHeadingSuffix: 'in this Company',
    emptyProductsText: 'This company has no products listed yet.',
    selfBlockLabel: 'This is Your Company',
    topContainerGradient: 'bg-gradient-to-r from-[#0B4F9C] to-[#2E86DE]',
    topContainerBorder: 'border-[#60A5FA]/60',
    dashboardHeaderGradient: 'bg-gradient-to-r from-[#0B4F9C] to-[#2E86DE]',
    ownerBorderClass: 'border-[#60A5FA]',
    ownerBadgeBgClass: 'bg-[#0B4F9C]',
    ownerLabelTextClass: 'text-sky-100',
    logoBorderClass: 'border-[#93C5FD]',
    logoLabelTextClass: 'text-sky-100',
    badgePillClass: 'bg-[#0B4F9C] text-white border border-sky-300/40',
    chipActiveClass: 'bg-gradient-to-r from-[#0B4F9C] to-[#2E86DE] text-white shadow-sm shadow-blue-950/40',
    accentTextClass: 'text-sky-400',
  },
  Factory: {
    category: 'Factory',
    dirKey: 'factory',
    profileScreen: 'factory_profile',
    navLabel: 'My Factory',
    dashboardHeaderLabel: 'My Factory (Vendor)',
    shortNoun: 'Factory',
    ownerLabel: 'Factory Manager',
    ownerBadge: 'OWNER',
    logoLabel: 'Factory Logo',
    cacSectionLabel: 'CAC Certificate',
    verifiedBadgeText: 'Factory - Verified',
    typeBadgeText: 'Factory',
    searchPlaceholder: 'Search in this factory... e.g. Cartons, Bulk, Direct',
    productsHeadingSuffix: 'in this Factory',
    emptyProductsText: 'This factory has no products listed yet.',
    selfBlockLabel: 'This is Your Factory',
    topContainerGradient: 'bg-gradient-to-r from-[#2F3542] to-[#FF7A00]',
    topContainerBorder: 'border-[#FF7A00]/60',
    dashboardHeaderGradient: 'bg-gradient-to-r from-[#2F3542] to-[#FF7A00]',
    ownerBorderClass: 'border-[#FF7A00]',
    ownerBadgeBgClass: 'bg-[#2F3542]',
    ownerLabelTextClass: 'text-amber-100',
    logoBorderClass: 'border-[#FF7A00]',
    logoLabelTextClass: 'text-amber-200',
    badgePillClass: 'bg-[#2F3542] text-white border border-[#FF7A00]/60',
    chipActiveClass: 'bg-gradient-to-r from-[#2F3542] to-[#FF7A00] text-white shadow-sm shadow-slate-950/40',
    accentTextClass: 'text-orange-400',
  },
  Farm: {
    category: 'Farm',
    dirKey: 'farm',
    profileScreen: 'farm_profile',
    navLabel: 'My Farm',
    dashboardHeaderLabel: 'My Farm (Vendor)',
    shortNoun: 'Farm',
    ownerLabel: 'Farm Owner',
    ownerBadge: 'OWNER',
    logoLabel: 'Farm Logo',
    cacSectionLabel: 'CAC Certificate',
    verifiedBadgeText: 'Farm - Verified',
    typeBadgeText: 'Farm',
    searchPlaceholder: 'Search in this farm... e.g. Rice, Maize, Poultry, Fish',
    productsHeadingSuffix: 'in this Farm',
    emptyProductsText: 'This farm has no produce listed yet.',
    selfBlockLabel: 'This is Your Farm',
    topContainerGradient: 'bg-gradient-to-r from-[#2E7D32] to-[#66BB6A]',
    topContainerBorder: 'border-emerald-300/60',
    dashboardHeaderGradient: 'bg-gradient-to-r from-[#2E7D32] to-[#43A047]',
    ownerBorderClass: 'border-[#A5D6A7]',
    ownerBadgeBgClass: 'bg-[#1B5E20]',
    ownerLabelTextClass: 'text-emerald-100',
    logoBorderClass: 'border-[#A5D6A7]',
    logoLabelTextClass: 'text-emerald-100',
    badgePillClass: 'bg-[#2E7D32] text-white border border-emerald-300/40',
    chipActiveClass: 'bg-gradient-to-r from-[#2E7D32] to-[#66BB6A] text-white shadow-sm shadow-emerald-950/40',
    accentTextClass: 'text-emerald-400',
  },
};

export function getBusinessCategoryTheme(raw?: string | null): BusinessCategoryTheme {
  return BUSINESS_CATEGORY_THEMES[normalizeBusinessCategory(raw)];
}

// Local supplement cache for business_category / cac_rc_number / farm_size in case DB columns aren't added yet
const SHOP_CATEGORY_META_KEY = 'naznet_shop_category_meta_v1';

export interface ShopCategoryMetaSupplement {
  businessCategory?: BusinessCategoryLabel;
  businessType?: string;
  cacRcNumber?: string;
  farmSize?: string;
  sellingLocation?: string;
}

export function saveShopCategoryMetaSupplement(
  shopIdOrOwnerId: string,
  meta: ShopCategoryMetaSupplement
): void {
  if (!shopIdOrOwnerId || typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(SHOP_CATEGORY_META_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[String(shopIdOrOwnerId)] = {
      ...(map[String(shopIdOrOwnerId)] || {}),
      ...meta,
    };
    localStorage.setItem(SHOP_CATEGORY_META_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getShopCategoryMetaSupplement(
  shopIdOrOwnerId?: string | null
): ShopCategoryMetaSupplement {
  if (!shopIdOrOwnerId || typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SHOP_CATEGORY_META_KEY);
    if (!raw) return {};
    const map = JSON.parse(raw);
    return map?.[String(shopIdOrOwnerId)] || {};
  } catch {
    return {};
  }
}

export function resolveShopBusinessCategory(shopRow: any, fallbackCategory?: string | null): BusinessCategoryLabel {
  if (shopRow?.business_category) {
    return normalizeBusinessCategory(shopRow.business_category);
  }
  const suppById = getShopCategoryMetaSupplement(shopRow?.id);
  if (suppById.businessCategory) return normalizeBusinessCategory(suppById.businessCategory);
  const suppByOwner = getShopCategoryMetaSupplement(shopRow?.owner_id);
  if (suppByOwner.businessCategory) return normalizeBusinessCategory(suppByOwner.businessCategory);
  if (fallbackCategory) return normalizeBusinessCategory(fallbackCategory);
  return 'Market Shop';
}

export function resolveMerchantRegistrationCategory(
  shopRow: any,
  directoryBusinessType?: string | null
): string {
  if (!shopRow || !shopRow.id) return '';

  const directBusinessType = String(shopRow?.business_type || shopRow?.businessType || '').trim();
  if (directBusinessType) return normalizeMarketCategory(directBusinessType);

  const directCategory = String(shopRow?.category || '').trim();
  if (directCategory && directCategory.toLowerCase() !== 'general') {
    return normalizeMarketCategory(directCategory);
  }

  const suppById = getShopCategoryMetaSupplement(shopRow?.id);
  if (suppById.businessType && suppById.businessType.trim()) {
    return normalizeMarketCategory(suppById.businessType.trim());
  }

  const suppByOwner = getShopCategoryMetaSupplement(shopRow?.owner_id);
  if (suppByOwner.businessType && suppByOwner.businessType.trim()) {
    return normalizeMarketCategory(suppByOwner.businessType.trim());
  }

  const dirType = String(directoryBusinessType || '').trim();
  if (dirType) return normalizeMarketCategory(dirType);

  const desc = String(shopRow?.description || '').trim();
  if (desc) {
    const firstPart = desc.split('•')[0].trim();
    if (firstPart && firstPart.length <= 65) {
      return normalizeMarketCategory(firstPart);
    }
  }

  const bizCat = String(shopRow?.business_category || '').trim();
  if (bizCat) return normalizeMarketCategory(bizCat);
  if (suppById.businessCategory) return normalizeMarketCategory(suppById.businessCategory);
  if (suppByOwner.businessCategory) return normalizeMarketCategory(suppByOwner.businessCategory);

  return 'General Merchandise';
}

export function resolveShopCacRcNumber(shopRow: any, fallbackRc?: string | null): string {
  const fromRow = String(shopRow?.cac_rc_number || shopRow?.rc_number || '').trim();
  if (fromRow) return fromRow;
  const suppById = getShopCategoryMetaSupplement(shopRow?.id);
  if (suppById.cacRcNumber) return suppById.cacRcNumber.trim();
  const suppByOwner = getShopCategoryMetaSupplement(shopRow?.owner_id);
  if (suppByOwner.cacRcNumber) return suppByOwner.cacRcNumber.trim();
  return String(fallbackRc || '').trim();
}
