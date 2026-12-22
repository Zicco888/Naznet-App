import { NIGERIA_STATES_ALL } from '../data/nigeriaDirectoryCatalog';

export const NATIONWIDE_SELLING_LOCATION = 'Nationwide (All Nigeria)';

const PRIORITY_SELLING_LOCATIONS: string[] = [
  NATIONWIDE_SELLING_LOCATION,
  'Kano',
  'Lagos',
  'Abuja FCT',
  'Kaduna',
  'Jos / Plateau',
  'Port Harcourt / Rivers',
  'Enugu',
  'Ibadan / Oyo',
];

// States already represented in the priority list above (normalized lowercase)
const PRIORITY_COVERED_STATES = new Set([
  'kano',
  'lagos',
  'fct abuja',
  'abuja fct',
  'kaduna',
  'plateau',
  'rivers',
  'enugu',
  'oyo',
]);

const REMAINING_STATES: string[] = NIGERIA_STATES_ALL.filter(
  (st) => !PRIORITY_COVERED_STATES.has(st.trim().toLowerCase())
);

/**
 * Full dropdown options for "Where do you want to sell? *"
 * Priority cities/states first, followed by all remaining Nigerian states (36 States + FCT total).
 */
export const SELLING_LOCATION_OPTIONS: string[] = [
  ...PRIORITY_SELLING_LOCATIONS,
  ...REMAINING_STATES,
];

/**
 * Buyer-facing location filter options for Naznet Market.
 * Selecting any state/city shows items with sellingLocation === that location OR Nationwide.
 */
export const BUYER_SELLING_LOCATION_FILTERS: string[] = [
  'All Locations',
  ...PRIORITY_SELLING_LOCATIONS.filter((loc) => loc !== NATIONWIDE_SELLING_LOCATION),
  ...REMAINING_STATES,
];

/**
 * Quick-access chips shown alongside the full state dropdown in Naznet Market.
 */
export const QUICK_BUYER_LOCATION_CHIPS: string[] = [
  'All Locations',
  'Kano',
  'Lagos',
  'Abuja FCT',
  'Kaduna',
  'Jos / Plateau',
  'Port Harcourt / Rivers',
  'Enugu',
  'Ibadan / Oyo',
];

export function isNationwideSellingLocation(val?: string | null): boolean {
  const clean = String(val || '').trim().toLowerCase();
  if (!clean) return false;
  return (
    clean === 'nationwide' ||
    clean.startsWith('nationwide') ||
    clean.includes('all nigeria')
  );
}

/**
 * Canonicalizes equivalent state/city labels so filtering matches cleanly across
 * both new sellingLocation values and legacy state names.
 */
export function canonicalizeSellingLocation(val?: string | null): string {
  const clean = String(val || '').trim().toLowerCase();
  if (!clean) return '';
  if (isNationwideSellingLocation(clean)) return 'nationwide';
  if (clean === 'abuja fct' || clean === 'fct abuja' || clean === 'abuja' || clean === 'fct') {
    return 'abuja fct';
  }
  if (clean === 'jos / plateau' || clean === 'plateau' || clean === 'jos') {
    return 'jos / plateau';
  }
  if (
    clean === 'port harcourt / rivers' ||
    clean === 'rivers' ||
    clean === 'port harcourt'
  ) {
    return 'port harcourt / rivers';
  }
  if (clean === 'ibadan / oyo' || clean === 'oyo' || clean === 'ibadan') {
    return 'ibadan / oyo';
  }
  return clean;
}

/**
 * Maps a sellingLocation value (e.g. "Kano", "Abuja FCT", "Jos / Plateau")
 * to the exact matching state entry in NIGERIA_STATES_ALL.
 * Returns fallbackState if sellingLocation is Nationwide or empty.
 */
export function resolveNigeriaStateFromSellingLocation(
  val?: string | null,
  fallbackState = 'FCT Abuja'
): string {
  const clean = String(val || '').trim();
  if (!clean || isNationwideSellingLocation(clean)) {
    return fallbackState;
  }
  const canonical = canonicalizeSellingLocation(clean);
  if (canonical === 'abuja fct') return 'FCT Abuja';
  if (canonical === 'jos / plateau') return 'Plateau';
  if (canonical === 'port harcourt / rivers') return 'Rivers';
  if (canonical === 'ibadan / oyo') return 'Oyo';

  const exactMatch = NIGERIA_STATES_ALL.find(
    (st) => st.trim().toLowerCase() === clean.toLowerCase()
  );
  if (exactMatch) return exactMatch;

  const partialMatch = NIGERIA_STATES_ALL.find((st) =>
    clean.toLowerCase().includes(st.trim().toLowerCase())
  );
  return partialMatch || fallbackState;
}

/**
 * Formats the buyer-facing badge text for a sellingLocation value:
 * - Nationwide -> "Nationwide - Available Anywhere in Nigeria"
 * - Kano -> "Available in Kano"
 * - Lagos -> "Available in Lagos"
 * - Any other state/city -> "Available in {Location}"
 */
export function formatSellingLocationBadge(val?: string | null): string | null {
  const clean = String(val || '').trim();
  if (!clean) return null;
  if (isNationwideSellingLocation(clean)) {
    return 'Nationwide - Available Anywhere in Nigeria';
  }
  return `Available in ${clean}`;
}

/**
 * Core filtering rule:
 * When buyer filters by a location (e.g. Kano), ONLY show items whose
 * sellingLocation matches Kano OR is Nationwide.
 */
export function matchesSellingLocationFilter(
  itemSellingLocation: string | null | undefined,
  selectedFilter: string,
  fallbackState?: string | null
): boolean {
  const filterClean = String(selectedFilter || '').trim();
  if (
    !filterClean ||
    filterClean === 'All' ||
    filterClean === 'All Locations' ||
    filterClean === 'All Markets' ||
    filterClean === 'All States'
  ) {
    return true;
  }

  const effectiveLocation =
    String(itemSellingLocation || '').trim() || String(fallbackState || '').trim();
  if (!effectiveLocation) return false;

  if (isNationwideSellingLocation(effectiveLocation)) {
    return true;
  }

  return (
    canonicalizeSellingLocation(effectiveLocation) ===
    canonicalizeSellingLocation(filterClean)
  );
}

// Local supplement cache so sellingLocation persists even if PocketBase strips unknown columns
const SELLING_LOCATION_SUPPLEMENT_KEY = 'naznet_selling_location_supplement_v1';

export function saveSellingLocationSupplement(
  key: string | null | undefined,
  sellingLocation: string | null | undefined
): void {
  const cleanKey = String(key || '').trim();
  const cleanVal = String(sellingLocation || '').trim();
  if (!cleanKey || !cleanVal || typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(SELLING_LOCATION_SUPPLEMENT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[cleanKey] = cleanVal;
    localStorage.setItem(SELLING_LOCATION_SUPPLEMENT_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getSellingLocationSupplement(key?: string | null): string {
  const cleanKey = String(key || '').trim();
  if (!cleanKey || typeof window === 'undefined') return '';
  try {
    const raw = localStorage.getItem(SELLING_LOCATION_SUPPLEMENT_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw);
    return typeof map?.[cleanKey] === 'string' ? map[cleanKey].trim() : '';
  } catch {
    return '';
  }
}

export function resolveShopSellingLocation(
  shopRow?: any,
  fallback?: string | null
): string {
  const direct = String(
    shopRow?.sellingLocation ||
      shopRow?.selling_location ||
      ''
  ).trim();
  if (direct) return direct;

  if (shopRow?.id) {
    const byId = getSellingLocationSupplement(`shop:${shopRow.id}`) || getSellingLocationSupplement(String(shopRow.id));
    if (byId) return byId;
  }
  if (shopRow?.shop_id) {
    const byShopId = getSellingLocationSupplement(`shop:${shopRow.shop_id}`) || getSellingLocationSupplement(String(shopRow.shop_id));
    if (byShopId) return byShopId;
  }
  if (shopRow?.owner_id) {
    const byOwner = getSellingLocationSupplement(`owner:${shopRow.owner_id}`) || getSellingLocationSupplement(String(shopRow.owner_id));
    if (byOwner) return byOwner;
  }
  if (fallback && String(fallback).trim()) {
    return String(fallback).trim();
  }
  return '';
}

export function resolveProductSellingLocation(
  prodRow?: any,
  shopRow?: any,
  fallback?: string | null
): string {
  const direct = String(
    prodRow?.sellingLocation ||
      prodRow?.selling_location ||
      ''
  ).trim();
  if (direct) return direct;

  if (prodRow?.id) {
    const byProd = getSellingLocationSupplement(`product:${prodRow.id}`);
    if (byProd) return byProd;
  }

  const fromShop = resolveShopSellingLocation(shopRow);
  if (fromShop) return fromShop;

  const shopIdRef = prodRow?.shop_id || prodRow?.vendor_id || prodRow?.merchantId;
  if (shopIdRef) {
    const byShopRef =
      getSellingLocationSupplement(`shop:${shopIdRef}`) ||
      getSellingLocationSupplement(String(shopIdRef));
    if (byShopRef) return byShopRef;
  }

  if (fallback && String(fallback).trim()) {
    return String(fallback).trim();
  }
  return '';
}
