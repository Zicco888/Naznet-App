import { runPbRequest, escapePbFilterValue } from './pocketbaseClient';
import {
  canonicalizeSellingLocation,
  isNationwideSellingLocation,
  resolveNigeriaStateFromSellingLocation,
} from './sellingLocation';

export type InvoiceDeliveryOption = 'naznet_delivery' | 'pickup' | 'shop_rider';

export type RiderVehicleType =
  | 'Napep'
  | 'Okada / Bike'
  | 'Pickup / Hilux'
  | 'Mini Bus / Van'
  | 'Canter'
  | 'Dyna'
  | 'Truck (10 Tyres)'
  | 'Trailer'
  | 'Tipper';

export const RIDER_VEHICLE_OPTIONS: Array<{ value: RiderVehicleType; label: string }> = [
  { value: 'Napep', label: 'Napep' },
  { value: 'Okada / Bike', label: 'Okada / Bike' },
  { value: 'Pickup / Hilux', label: 'Pickup / Hilux' },
  { value: 'Mini Bus / Van', label: 'Mini Bus / Van' },
  { value: 'Canter', label: 'Canter' },
  { value: 'Dyna', label: 'Dyna' },
  { value: 'Truck (10 Tyres)', label: 'Truck (10 Tyres)' },
  { value: 'Trailer', label: 'Trailer' },
  { value: 'Tipper', label: 'Tipper' },
];

export const DELIVERY_OPTION_LABELS: Record<InvoiceDeliveryOption, string> = {
  naznet_delivery: 'Naznet Market zata kawomaka har inda kake - Delivery with Charges',
  pickup: 'Za ka zo ka karba da kanka - Pickup Yourself (FREE)',
  shop_rider: "Contact Shop's Riders - Tuntuɓi Rider na Shagon",
};

export const DELIVERY_OPTION_SHORT_LABELS: Record<InvoiceDeliveryOption, string> = {
  naznet_delivery: 'Naznet Delivery',
  pickup: 'Pickup Yourself (FREE)',
  shop_rider: "Contact Shop's Riders",
};

export const PICKUP_RECEIPT_NOTICE =
  'Pickup - Come and collect yourself OR send someone with Escrow Code';

// ============================================================================
// SHOP CATEGORY -> ALLOWED PRODUCT TYPES FILTERING
// Used consistently in Add Product, Create Invoice, and Add to Cart.
// ============================================================================

export const ALL_PRODUCT_TYPES: string[] = [
  'Phone Piece',
  'Accessory Piece',
  'Roll',
  'Roll (Fabric)',
  'Roll (Wire)',
  'Pack',
  'Piece',
  'Box',
  'Carton',
  'Bag',
  'Sack',
  'Bottle',
  'Crate',
  'Plastic Jerrycan',
  'Bale',
  'Set',
  'Other',
];

export const SHOP_CATEGORY_PRODUCT_TYPES: Record<string, string[]> = {
  'Phones & Accessories': [
    'Phone Piece',
    'Accessory Piece',
    'Roll',
    'Pack',
    'Piece',
    'Box',
    'Other',
  ],
  'Foodstuffs & Provisions': [
    'Bag',
    'Sack',
    'Carton',
    'Bottle',
    'Crate',
    'Plastic Jerrycan',
    'Pack',
    'Piece',
    'Other',
  ],
  'Clothes & Fashion': [
    'Piece',
    'Pack',
    'Roll (Fabric)',
    'Box',
    'Bale',
    'Other',
  ],
  'Electronics & Power': [
    'Piece',
    'Pack',
    'Box',
    'Carton',
    'Roll (Wire)',
    'Other',
  ],
  'Vehicles & Spare Parts': [
    'Piece',
    'Pack',
    'Box',
    'Carton',
    'Set',
    'Other',
  ],
  'Appliances & Solar': [
    'Piece',
    'Pack',
    'Box',
    'Carton',
    'Set',
    'Other',
  ],
  'Beauty & Cosmetics': [
    'Bottle',
    'Pack',
    'Piece',
    'Box',
    'Set',
    'Other',
  ],
  'General Merchandise': [...ALL_PRODUCT_TYPES],
};

const LEGACY_PRODUCT_TYPE_ALIASES: Record<string, string> = {
  'bag / buhu': 'Bag',
  'carton / kwali': 'Carton',
  'piece / guda': 'Piece',
  'bottle / kwalba': 'Bottle',
  'pack / fakiti': 'Pack',
  'pcs': 'Piece',
  'pc': 'Piece',
};

export function normalizeCanonicalShopCategory(rawCategory?: string | null): string {
  const clean = String(rawCategory || '').trim();
  if (!clean) return 'General Merchandise';
  const lower = clean.toLowerCase();

  if (lower === 'phones & accessories' || lower.includes('phone') || lower.includes('mobile')) {
    return 'Phones & Accessories';
  }
  if (
    lower === 'foodstuffs & provisions' ||
    lower.includes('foodstuff') ||
    lower.includes('provision') ||
    lower.includes('grocery') ||
    lower.includes('farm') ||
    lower.includes('grain') ||
    lower.includes('agriculture') ||
    lower.includes('food')
  ) {
    return 'Foodstuffs & Provisions';
  }
  if (
    lower === 'clothes & fashion' ||
    lower.includes('cloth') ||
    lower.includes('fashion') ||
    lower.includes('apparel') ||
    lower.includes('textile') ||
    lower.includes('fabric') ||
    lower.includes('garment')
  ) {
    return 'Clothes & Fashion';
  }
  if (
    lower === 'electronics & power' ||
    lower.includes('electronic') ||
    lower.includes('electrical') ||
    lower.includes('power') ||
    lower.includes('computer')
  ) {
    return 'Electronics & Power';
  }
  if (
    lower === 'vehicles & spare parts' ||
    lower.includes('vehicle') ||
    lower.includes('spare part') ||
    lower.includes('automobile') ||
    lower.includes('auto part') ||
    lower.includes('motor')
  ) {
    return 'Vehicles & Spare Parts';
  }
  if (
    lower === 'appliances & solar' ||
    lower.includes('appliance') ||
    lower.includes('solar') ||
    lower.includes('inverter')
  ) {
    return 'Appliances & Solar';
  }
  if (
    lower === 'beauty & cosmetics' ||
    lower.includes('beauty') ||
    lower.includes('cosmetic') ||
    lower.includes('skincare') ||
    lower.includes('perfume') ||
    lower.includes('salon')
  ) {
    return 'Beauty & Cosmetics';
  }
  return 'General Merchandise';
}

export function getProductTypesForShopCategory(shopCategory?: string | null): string[] {
  const canonical = normalizeCanonicalShopCategory(shopCategory);
  return [...(SHOP_CATEGORY_PRODUCT_TYPES[canonical] || ALL_PRODUCT_TYPES)];
}

export function getDefaultProductTypeForCategory(shopCategory?: string | null): string {
  const allowed = getProductTypesForShopCategory(shopCategory);
  return allowed[0] || 'Piece';
}

export function normalizeProductTypeLabel(rawType?: string | null): string {
  const clean = String(rawType || '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (LEGACY_PRODUCT_TYPE_ALIASES[lower]) {
    return LEGACY_PRODUCT_TYPE_ALIASES[lower];
  }
  const exact = ALL_PRODUCT_TYPES.find((t) => t.toLowerCase() === lower);
  return exact || clean;
}

/**
 * Ensures a Product Type belongs to the shop's allowed category list.
 * Returns '' if the stored type is disallowed for the shop's category
 * (e.g. Bag/Carton/Sack/Crate/Plastic Jerrycan are rejected for Phones & Accessories).
 */
export function sanitizeProductTypeForCategory(
  rawType?: string | null,
  shopCategory?: string | null
): string {
  const normalized = normalizeProductTypeLabel(rawType);
  if (!normalized) return '';
  const allowed = getProductTypesForShopCategory(shopCategory);
  const directMatch = allowed.find((t) => t.toLowerCase() === normalized.toLowerCase());
  if (directMatch) return directMatch;

  // Map generic "Roll" to "Roll (Fabric)" or "Roll (Wire)" if category uses a specific roll variant
  if (normalized.toLowerCase().startsWith('roll')) {
    const rollMatch = allowed.find((t) => t.toLowerCase().startsWith('roll'));
    if (rollMatch) return rollMatch;
  }

  return '';
}

// ============================================================================
// NAZNET DELIVERY RATES: IN STATE vs NATIONWIDE (Admin-Configurable)
// ============================================================================

export type DeliveryScope = 'in_state' | 'nationwide';

export interface DualDeliveryRate {
  inState: number;
  nationwide: number;
}

export type DeliveryRateKey =
  | 'phonePiece'
  | 'accessoryPiece'
  | 'roll'
  | 'pack'
  | 'piece'
  | 'box'
  | 'carton'
  | 'bag50kg'
  | 'bag25kgAndBelow'
  | 'sack'
  | 'bottle'
  | 'crate'
  | 'plasticJerrycan'
  | 'bale'
  | 'set'
  | 'other';

export type DeliveryChargeRates = Record<DeliveryRateKey, DualDeliveryRate>;

export const DEFAULT_DELIVERY_CHARGE_RATES: DeliveryChargeRates = {
  phonePiece: { inState: 1500, nationwide: 3000 },
  accessoryPiece: { inState: 800, nationwide: 1500 },
  roll: { inState: 1000, nationwide: 3000 },
  pack: { inState: 1000, nationwide: 3000 },
  piece: { inState: 500, nationwide: 1500 },
  box: { inState: 1000, nationwide: 2500 },
  carton: { inState: 1000, nationwide: 3000 },
  bag50kg: { inState: 500, nationwide: 2500 },
  bag25kgAndBelow: { inState: 300, nationwide: 1500 },
  sack: { inState: 400, nationwide: 2000 },
  bottle: { inState: 200, nationwide: 1000 },
  crate: { inState: 200, nationwide: 1000 },
  plasticJerrycan: { inState: 400, nationwide: 2000 },
  bale: { inState: 1500, nationwide: 4000 },
  set: { inState: 1000, nationwide: 2500 },
  other: { inState: 400, nationwide: 2000 },
};

export const DELIVERY_RATE_FIELDS: Array<{
  key: DeliveryRateKey;
  label: string;
  helper: string;
}> = [
  { key: 'phonePiece', label: 'Phone Piece', helper: 'Smartphones, tablets & mobile handsets' },
  { key: 'accessoryPiece', label: 'Accessory Piece', helper: 'Chargers, pouches, earpods, cables' },
  { key: 'roll', label: 'Roll', helper: 'Roll, Roll (Fabric), Roll (Wire)' },
  { key: 'pack', label: 'Pack', helper: 'Per pack' },
  { key: 'piece', label: 'Piece (Non-Phone)', helper: 'Clothes, general items, electronics, parts' },
  { key: 'box', label: 'Box', helper: 'Per box' },
  { key: 'carton', label: 'Carton', helper: 'Per carton' },
  { key: 'bag50kg', label: 'Bag 50kg', helper: 'Per 50kg bag (and above)' },
  { key: 'bag25kgAndBelow', label: 'Bag 25kg and below', helper: 'Per 25kg, 10kg, 5kg, 1kg bag' },
  { key: 'sack', label: 'Sack', helper: 'Per sack' },
  { key: 'bottle', label: 'Bottle', helper: 'Per bottle' },
  { key: 'crate', label: 'Crate', helper: 'Per crate' },
  { key: 'plasticJerrycan', label: 'Plastic Jerrycan', helper: 'Per jerrycan (all litre sizes)' },
  { key: 'bale', label: 'Bale', helper: 'Per bale (clothes / textiles)' },
  { key: 'set', label: 'Set', helper: 'Per set (parts, appliances, cosmetics)' },
  { key: 'other', label: 'Other', helper: 'Per other item' },
];

export const DELIVERY_SETTINGS_STORAGE_KEY = 'naznet_delivery_charge_rates_v2';
export const DELIVERY_SETTINGS_UPDATED_EVENT = 'naznet_delivery_settings_updated';

function sanitizeRate(val: unknown, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n);
}

function parseDualRate(
  raw: any,
  key: DeliveryRateKey,
  snakeAliases: string[] = []
): DualDeliveryRate {
  const def = DEFAULT_DELIVERY_CHARGE_RATES[key];
  if (!raw || typeof raw !== 'object') {
    return { ...def };
  }

  const directObj = raw[key];
  if (directObj && typeof directObj === 'object') {
    return {
      inState: sanitizeRate(
        directObj.inState ?? directObj.in_state ?? directObj.local,
        def.inState
      ),
      nationwide: sanitizeRate(
        directObj.nationwide ?? directObj.interstate ?? directObj.national,
        def.nationwide
      ),
    };
  }

  // Check flat key variants (e.g. phonePiece_inState / phone_piece_in_state)
  const keysToCheck = [key, ...snakeAliases];
  let inStateVal: unknown;
  let nationwideVal: unknown;

  for (const k of keysToCheck) {
    if (inStateVal === undefined) {
      inStateVal = raw[`${k}_inState`] ?? raw[`${k}_in_state`] ?? raw[`${k}InState`];
    }
    if (nationwideVal === undefined) {
      nationwideVal = raw[`${k}_nationwide`] ?? raw[`${k}Nationwide`];
    }
  }

  return {
    inState: sanitizeRate(inStateVal, def.inState),
    nationwide: sanitizeRate(nationwideVal, def.nationwide),
  };
}

export function normalizeDeliveryChargeRates(raw?: any): DeliveryChargeRates {
  if (!raw || typeof raw !== 'object') {
    return cloneDefaultDeliveryRates();
  }
  const source =
    raw.rates && typeof raw.rates === 'object'
      ? { ...raw, ...raw.rates }
      : raw;

  return {
    phonePiece: parseDualRate(source, 'phonePiece', ['phone_piece']),
    accessoryPiece: parseDualRate(source, 'accessoryPiece', ['accessory_piece']),
    roll: parseDualRate(source, 'roll'),
    pack: parseDualRate(source, 'pack'),
    piece: parseDualRate(source, 'piece'),
    box: parseDualRate(source, 'box'),
    carton: parseDualRate(source, 'carton'),
    bag50kg: parseDualRate(source, 'bag50kg', ['bag_50kg']),
    bag25kgAndBelow: parseDualRate(source, 'bag25kgAndBelow', ['bag_25kg_and_below', 'bag25kg']),
    sack: parseDualRate(source, 'sack'),
    bottle: parseDualRate(source, 'bottle'),
    crate: parseDualRate(source, 'crate'),
    plasticJerrycan: parseDualRate(source, 'plasticJerrycan', ['plastic_jerrycan', 'jerrycan']),
    bale: parseDualRate(source, 'bale'),
    set: parseDualRate(source, 'set'),
    other: parseDualRate(source, 'other'),
  };
}

export function cloneDefaultDeliveryRates(): DeliveryChargeRates {
  const out = {} as DeliveryChargeRates;
  (Object.keys(DEFAULT_DELIVERY_CHARGE_RATES) as DeliveryRateKey[]).forEach((k) => {
    out[k] = { ...DEFAULT_DELIVERY_CHARGE_RATES[k] };
  });
  return out;
}

export function getCachedDeliveryChargeRates(): DeliveryChargeRates {
  if (typeof window === 'undefined') return cloneDefaultDeliveryRates();
  try {
    const raw = localStorage.getItem(DELIVERY_SETTINGS_STORAGE_KEY);
    if (!raw) return cloneDefaultDeliveryRates();
    return normalizeDeliveryChargeRates(JSON.parse(raw));
  } catch {
    return cloneDefaultDeliveryRates();
  }
}

export function cacheDeliveryChargeRates(rates: DeliveryChargeRates): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DELIVERY_SETTINGS_STORAGE_KEY, JSON.stringify(rates));
    window.dispatchEvent(new CustomEvent(DELIVERY_SETTINGS_UPDATED_EVENT, { detail: rates }));
  } catch {
    // ignore storage errors
  }
}

/**
 * Fetch Admin Delivery Charges Settings from PocketBase `delivery_settings` collection
 * (falls back gracefully to cached/default values if not yet created in PocketBase).
 */
export async function fetchDeliveryChargeRatesFromPocketBase(): Promise<{
  rates: DeliveryChargeRates;
  recordId: string | null;
  loadedFromPocketBase: boolean;
}> {
  try {
    const list: any[] = await runPbRequest((client) =>
      client.collection('delivery_settings').getFullList({ sort: '-updated' })
    );
    if (Array.isArray(list) && list.length > 0) {
      const top = list[0];
      const hasDualSchema =
        (top?.rates &&
          typeof top.rates === 'object' &&
          typeof top.rates?.phonePiece === 'object') ||
        top?.phonePiece_inState !== undefined ||
        top?.phonePiece_nationwide !== undefined;
      if (hasDualSchema) {
        const normalized = normalizeDeliveryChargeRates(top);
        cacheDeliveryChargeRates(normalized);
        return {
          rates: normalized,
          recordId: top?.id ? String(top.id) : null,
          loadedFromPocketBase: true,
        };
      }
      return {
        rates: getCachedDeliveryChargeRates(),
        recordId: top?.id ? String(top.id) : null,
        loadedFromPocketBase: false,
      };
    }
  } catch {
    // Fallback to local cache / defaults if collection is not provisioned yet
  }

  return {
    rates: getCachedDeliveryChargeRates(),
    recordId: null,
    loadedFromPocketBase: false,
  };
}

/**
 * Save Admin Delivery Charges Settings to PocketBase `delivery_settings` collection
 * and immediately update local cache + broadcast live change across the app.
 */
export async function saveDeliveryChargeRatesToPocketBase(
  inputRates: DeliveryChargeRates
): Promise<{
  success: boolean;
  rates: DeliveryChargeRates;
  savedToPocketBase: boolean;
  error?: string;
}> {
  const normalized = normalizeDeliveryChargeRates(inputRates);
  cacheDeliveryChargeRates(normalized);

  const flatFields: Record<string, any> = {};
  (Object.keys(normalized) as DeliveryRateKey[]).forEach((k) => {
    flatFields[`${k}_inState`] = normalized[k].inState;
    flatFields[`${k}_nationwide`] = normalized[k].nationwide;
  });

  const payload: Record<string, any> = {
    ...flatFields,
    rates: normalized,
    schemaVersion: 2,
  };

  try {
    const existingList: any[] = await runPbRequest((client) =>
      client.collection('delivery_settings').getFullList({ sort: '-updated' })
    );
    if (Array.isArray(existingList) && existingList.length > 0 && existingList[0]?.id) {
      await runPbRequest((client) =>
        client.collection('delivery_settings').update(String(existingList[0].id), payload)
      );
      return { success: true, rates: normalized, savedToPocketBase: true };
    } else {
      await runPbRequest((client) => client.collection('delivery_settings').create(payload));
      return { success: true, rates: normalized, savedToPocketBase: true };
    }
  } catch (err: any) {
    // Still succeeds via local cache if PocketBase `delivery_settings` collection isn't created yet
    return {
      success: true,
      rates: normalized,
      savedToPocketBase: false,
      error: err?.message,
    };
  }
}

export function normalizeDeliveryOption(
  rawOption?: string | null,
  rawLegacyTypeOrFee?: string | number | null,
  deliveryFee?: number | null
): InvoiceDeliveryOption {
  const opt = String(rawOption || '').trim().toLowerCase();
  if (opt === 'naznet_delivery' || opt === 'naznet' || opt === 'delivery') {
    return 'naznet_delivery';
  }
  if (opt === 'shop_rider' || opt === 'rider' || opt === 'shop_riders') {
    return 'shop_rider';
  }
  if (opt === 'pickup' || opt === 'pickup_yourself') {
    return 'pickup';
  }

  const effectiveFee =
    typeof rawLegacyTypeOrFee === 'number' ? rawLegacyTypeOrFee : deliveryFee;
  const leg =
    typeof rawLegacyTypeOrFee === 'string'
      ? rawLegacyTypeOrFee.trim().toLowerCase()
      : '';
  if (leg === 'naznet_delivery' || leg === 'delivery') return 'naznet_delivery';
  if (leg === 'shop_rider' || leg === 'rider') return 'shop_rider';
  if (leg === 'pickup') return 'pickup';

  if (Number(effectiveFee || 0) > 0) return 'naznet_delivery';
  return 'pickup';
}

/**
 * Determines whether Naznet Delivery uses the In State rate or Nationwide rate:
 * - Customer's state === Shop's state -> 'in_state'
 * - Customer's state !== Shop's state -> 'nationwide'
 */
export function resolveDeliveryScope(
  shopState?: string | null,
  customerState?: string | null
): DeliveryScope {
  const cleanShop = String(shopState || '').trim();
  const cleanCust = String(customerState || '').trim();
  if (!cleanShop || !cleanCust) return 'in_state';

  const shopCanon = canonicalizeSellingLocation(cleanShop);
  const custCanon = canonicalizeSellingLocation(cleanCust);
  if (shopCanon && custCanon && shopCanon !== 'nationwide' && shopCanon === custCanon) {
    return 'in_state';
  }

  const shopResolved = resolveNigeriaStateFromSellingLocation(cleanShop, '').toLowerCase();
  const custResolved = resolveNigeriaStateFromSellingLocation(cleanCust, '').toLowerCase();
  if (shopResolved && custResolved && shopResolved === custResolved) {
    return 'in_state';
  }

  return 'nationwide';
}

export function formatDeliveryScopeLabel(scope?: DeliveryScope | string | null): string {
  return String(scope || '').toLowerCase() === 'nationwide' ? 'Nationwide' : 'In State';
}

/**
 * Checks whether Naznet Market Delivery (Option 1) is available for the given
 * shop location/sellingLocation and customer state.
 * Available for both In State and Nationwide orders whenever customer state is known.
 */
export function isNaznetDeliveryAvailableForState(
  shopSellingLocationOrState?: string | null,
  customerState?: string | null,
  shopFallbackState?: string | null
): boolean {
  const cleanCustomer = String(customerState || '').trim();
  if (!cleanCustomer) return false;

  const primaryShopLoc = String(shopSellingLocationOrState || '').trim();
  const fallbackShopLoc = String(shopFallbackState || '').trim();
  if (!primaryShopLoc && !fallbackShopLoc) return true;

  if (isNationwideSellingLocation(primaryShopLoc) || isNationwideSellingLocation(fallbackShopLoc)) {
    return true;
  }

  const shopCanon = canonicalizeSellingLocation(primaryShopLoc || fallbackShopLoc);
  const custCanon = canonicalizeSellingLocation(cleanCustomer);
  if (shopCanon && custCanon && shopCanon === custCanon) {
    return true;
  }

  const shopStateResolved = resolveNigeriaStateFromSellingLocation(primaryShopLoc || fallbackShopLoc, '').toLowerCase();
  const custStateResolved = resolveNigeriaStateFromSellingLocation(cleanCustomer, '').toLowerCase();
  if (shopStateResolved && custStateResolved && shopStateResolved === custStateResolved) {
    return true;
  }

  // Allow Nationwide Naznet Delivery across states as well (charged at Nationwide rates)
  return true;
}

export interface DeliveryFeeBreakdownItem {
  name: string;
  qty: number;
  productType: string;
  bagWeight?: string;
  rateLabel: string;
  scope: DeliveryScope;
  unitRate: number;
  lineFee: number;
}

export interface DeliveryFeeCalculationResult {
  totalFee: number;
  scope: DeliveryScope;
  scopeLabel: string;
  lines: DeliveryFeeBreakdownItem[];
}

function parseBagWeightKg(rawWeight?: string | null): number | null {
  const clean = String(rawWeight || '').trim().toLowerCase();
  if (!clean) return null;
  const m = clean.match(/(\d+(?:\.\d+)?)\s*kg/i) || clean.match(/^(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) ? val : null;
}

function resolveNormalizedProductType(item: {
  productType?: string | null;
  unit?: string | null;
  name?: string | null;
  description?: string | null;
  category?: string | null;
}): string {
  const rawType = String(item.productType || '').trim();
  if (rawType) {
    const lower = rawType.toLowerCase();
    if (lower === 'phone piece' || (lower.includes('phone') && lower.includes('piece'))) {
      return 'Phone Piece';
    }
    if (lower === 'accessory piece' || lower.includes('accessory')) {
      return 'Accessory Piece';
    }
    if (lower === 'roll (fabric)') return 'Roll (Fabric)';
    if (lower === 'roll (wire)') return 'Roll (Wire)';
    if (lower.startsWith('roll')) return 'Roll';
    if (lower.startsWith('bale')) return 'Bale';
    if (lower === 'set' || lower.startsWith('set ')) return 'Set';
    if (lower.startsWith('box')) return 'Box';
    if (lower.startsWith('bag')) return 'Bag';
    if (lower.startsWith('carton')) return 'Carton';
    if (lower.startsWith('piece') || lower === 'pcs' || lower === 'pc') return 'Piece';
    if (lower.startsWith('bottle')) return 'Bottle';
    if (lower.startsWith('crate')) return 'Crate';
    if (lower.includes('jerrycan')) return 'Plastic Jerrycan';
    if (lower.startsWith('sack')) return 'Sack';
    if (lower.startsWith('pack')) return 'Pack';
    if (lower === 'other') return 'Other';
    return rawType;
  }

  // Fallback inference from unit, category, or item name for legacy listings without explicit productType
  const catCanon = normalizeCanonicalShopCategory(item.category);
  const combined = `${item.unit || ''} ${item.name || ''} ${item.description || ''}`.toLowerCase();

  if (catCanon === 'Phones & Accessories') {
    if (/\bcharger\b|\bcase\b|\bpouch\b|\bcable\b|\bearpod\b|\bairpod\b|\bscreen\s*guard\b|\bpower\s*bank\b|\baccessory\b|\bheadset\b/.test(combined)) {
      return 'Accessory Piece';
    }
    if (/\broll\b/.test(combined)) return 'Roll';
    if (/\bpack\b/.test(combined)) return 'Pack';
    if (/\bbox\b/.test(combined)) return 'Box';
    return 'Phone Piece';
  }

  if (/\bjerry\s*can\b|\bjerrycan\b|\bgallon\b/.test(combined)) return 'Plastic Jerrycan';
  if (/\bbale\b|\bbales\b/.test(combined)) return 'Bale';
  if (/\broll\b|\brolls\b/.test(combined)) return 'Roll';
  if (/\bbox\b|\bboxes\b/.test(combined)) return 'Box';
  if (/\bset\b|\bsets\b/.test(combined)) return 'Set';
  if (/\bbag\b|\bbags\b|\bbuhu\b/.test(combined)) return 'Bag';
  if (/\bcarton\b|\bcartons\b|\bkwali\b/.test(combined)) return 'Carton';
  if (/\bcrate\b|\bcrates\b/.test(combined)) return 'Crate';
  if (/\bbottle\b|\bbottles\b|\bkwalba\b/.test(combined)) return 'Bottle';
  if (/\bsack\b|\bsacks\b/.test(combined)) return 'Sack';
  if (/\bpack\b|\bpacks\b|\bfakiti\b/.test(combined)) return 'Pack';
  if (/\bpcs\b|\bpiece\b|\bpieces\b|\bguda\b/.test(combined)) return 'Piece';

  if (catCanon === 'Beauty & Cosmetics') return 'Bottle';
  if (
    catCanon === 'Clothes & Fashion' ||
    catCanon === 'Electronics & Power' ||
    catCanon === 'Vehicles & Spare Parts' ||
    catCanon === 'Appliances & Solar'
  ) {
    return 'Piece';
  }
  return 'Other';
}

function pickScopeRate(dual: DualDeliveryRate | undefined, fallback: DualDeliveryRate, scope: DeliveryScope): number {
  const src = dual || fallback;
  return scope === 'nationwide' ? src.nationwide : src.inState;
}

export function calculateItemDeliveryUnitRate(
  item: {
    productType?: string | null;
    bagWeight?: string | null;
    unit?: string | null;
    name?: string | null;
    description?: string | null;
    category?: string | null;
  },
  rates: DeliveryChargeRates,
  scope: DeliveryScope = 'in_state'
): { productType: string; bagWeight?: string; rateLabel: string; unitRate: number } {
  const pType = resolveNormalizedProductType(item);

  if (pType === 'Bag') {
    const weightStr =
      String(item.bagWeight || '').trim() ||
      (String(item.name || '').match(/(\d+(?:\.\d+)?\s*kg)/i)?.[1] ?? '') ||
      (String(item.description || '').match(/(\d+(?:\.\d+)?\s*kg)/i)?.[1] ?? '');
    const kg = parseBagWeightKg(weightStr);
    // 50kg (or >25kg) = bag50kg rate; 25kg and below = bag25kgAndBelow rate
    if (kg !== null && kg > 25) {
      return {
        productType: 'Bag',
        bagWeight: weightStr || '50kg',
        rateLabel: `Bag (${weightStr || '50kg'})`,
        unitRate: pickScopeRate(rates.bag50kg, DEFAULT_DELIVERY_CHARGE_RATES.bag50kg, scope),
      };
    }
    return {
      productType: 'Bag',
      bagWeight: weightStr || '25kg & below',
      rateLabel: weightStr ? `Bag (${weightStr})` : 'Bag (25kg & below)',
      unitRate: pickScopeRate(
        rates.bag25kgAndBelow,
        DEFAULT_DELIVERY_CHARGE_RATES.bag25kgAndBelow,
        scope
      ),
    };
  }

  switch (pType) {
    case 'Phone Piece':
      return {
        productType: 'Phone Piece',
        rateLabel: 'Phone Piece',
        unitRate: pickScopeRate(rates.phonePiece, DEFAULT_DELIVERY_CHARGE_RATES.phonePiece, scope),
      };
    case 'Accessory Piece':
      return {
        productType: 'Accessory Piece',
        rateLabel: 'Accessory Piece',
        unitRate: pickScopeRate(
          rates.accessoryPiece,
          DEFAULT_DELIVERY_CHARGE_RATES.accessoryPiece,
          scope
        ),
      };
    case 'Roll':
    case 'Roll (Fabric)':
    case 'Roll (Wire)':
      return {
        productType: pType,
        rateLabel: pType,
        unitRate: pickScopeRate(rates.roll, DEFAULT_DELIVERY_CHARGE_RATES.roll, scope),
      };
    case 'Pack':
      return {
        productType: 'Pack',
        rateLabel: 'Pack',
        unitRate: pickScopeRate(rates.pack, DEFAULT_DELIVERY_CHARGE_RATES.pack, scope),
      };
    case 'Piece':
      return {
        productType: 'Piece',
        rateLabel: 'Piece',
        unitRate: pickScopeRate(rates.piece, DEFAULT_DELIVERY_CHARGE_RATES.piece, scope),
      };
    case 'Box':
      return {
        productType: 'Box',
        rateLabel: 'Box',
        unitRate: pickScopeRate(rates.box, DEFAULT_DELIVERY_CHARGE_RATES.box, scope),
      };
    case 'Carton':
      return {
        productType: 'Carton',
        rateLabel: 'Carton',
        unitRate: pickScopeRate(rates.carton, DEFAULT_DELIVERY_CHARGE_RATES.carton, scope),
      };
    case 'Sack':
      return {
        productType: 'Sack',
        rateLabel: 'Sack',
        unitRate: pickScopeRate(rates.sack, DEFAULT_DELIVERY_CHARGE_RATES.sack, scope),
      };
    case 'Bottle':
      return {
        productType: 'Bottle',
        rateLabel: 'Bottle',
        unitRate: pickScopeRate(rates.bottle, DEFAULT_DELIVERY_CHARGE_RATES.bottle, scope),
      };
    case 'Crate':
      return {
        productType: 'Crate',
        rateLabel: 'Crate',
        unitRate: pickScopeRate(rates.crate, DEFAULT_DELIVERY_CHARGE_RATES.crate, scope),
      };
    case 'Plastic Jerrycan':
      return {
        productType: 'Plastic Jerrycan',
        rateLabel: 'Plastic Jerrycan',
        unitRate: pickScopeRate(
          rates.plasticJerrycan,
          DEFAULT_DELIVERY_CHARGE_RATES.plasticJerrycan,
          scope
        ),
      };
    case 'Bale':
      return {
        productType: 'Bale',
        rateLabel: 'Bale',
        unitRate: pickScopeRate(rates.bale, DEFAULT_DELIVERY_CHARGE_RATES.bale, scope),
      };
    case 'Set':
      return {
        productType: 'Set',
        rateLabel: 'Set',
        unitRate: pickScopeRate(rates.set, DEFAULT_DELIVERY_CHARGE_RATES.set, scope),
      };
    default:
      return {
        productType: 'Other',
        rateLabel: 'Other',
        unitRate: pickScopeRate(rates.other, DEFAULT_DELIVERY_CHARGE_RATES.other, scope),
      };
  }
}

export function calculateNaznetDeliveryBreakdown(
  items: Array<{
    name: string;
    qty: number;
    productType?: string | null;
    bagWeight?: string | null;
    unit?: string | null;
    description?: string | null;
    category?: string | null;
  }>,
  rates: DeliveryChargeRates = getCachedDeliveryChargeRates(),
  scope: DeliveryScope = 'in_state'
): DeliveryFeeCalculationResult {
  const lines: DeliveryFeeBreakdownItem[] = [];
  let totalFee = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.round(Number(item.qty) || 0));
    if (qty <= 0) continue;
    const { productType, bagWeight, rateLabel, unitRate } = calculateItemDeliveryUnitRate(
      item,
      rates,
      scope
    );
    const lineFee = qty * unitRate;
    totalFee += lineFee;
    lines.push({
      name: item.name,
      qty,
      productType,
      bagWeight,
      rateLabel,
      scope,
      unitRate,
      lineFee,
    });
  }

  return {
    totalFee,
    scope,
    scopeLabel: formatDeliveryScopeLabel(scope),
    lines,
  };
}

export interface CartItemDeliveryBreakdownLine extends DeliveryFeeBreakdownItem {
  key: string;
  productId: string | number;
  sellerState: string;
  buyerState: string;
  scope: DeliveryScope;
  scopeLabel: string;
  routeBadge: string;
  displayText: string;
}

export interface MultiVendorCartDeliveryResult {
  totalDeliveryFee: number;
  buyerState: string;
  lines: CartItemDeliveryBreakdownLine[];
  byKey: Record<string, CartItemDeliveryBreakdownLine>;
  inStateCount: number;
  nationwideCount: number;
  summaryLabel: string;
}

/**
 * Multi-vendor cart delivery calculation:
 * Checks EVERY item in the cart independently using its own Seller / Available State
 * against the Buyer's selected State, then pulls the exact In State or Nationwide
 * per-unit rate for that item's Product Type from Admin Delivery Settings.
 * Cart delivery total = sum of all per-item delivery fees ONLY (no base distance or weight fees).
 */
export function calculateMultiVendorCartDelivery(
  items: Array<{
    key: string;
    productId: string | number;
    name: string;
    qty: number;
    productType?: string | null;
    bagWeight?: string | null;
    unit?: string | null;
    description?: string | null;
    category?: string | null;
    sellerState?: string | null;
  }>,
  buyerState: string,
  rates: DeliveryChargeRates = getCachedDeliveryChargeRates()
): MultiVendorCartDeliveryResult {
  const cleanBuyerState =
    resolveNigeriaStateFromSellingLocation(buyerState, '') || String(buyerState || '').trim();
  const lines: CartItemDeliveryBreakdownLine[] = [];
  const byKey: Record<string, CartItemDeliveryBreakdownLine> = {};
  let totalDeliveryFee = 0;
  let inStateCount = 0;
  let nationwideCount = 0;

  for (const item of items) {
    const qty = Math.max(0, Math.round(Number(item.qty) || 0));
    if (qty <= 0) continue;

    const cleanSellerState =
      resolveNigeriaStateFromSellingLocation(item.sellerState, '') ||
      String(item.sellerState || '').trim();

    const scope: DeliveryScope = resolveDeliveryScope(cleanSellerState, cleanBuyerState);
    const scopeLabel = formatDeliveryScopeLabel(scope);

    if (scope === 'in_state') {
      inStateCount += 1;
    } else {
      nationwideCount += 1;
    }

    const { productType, bagWeight, rateLabel, unitRate } = calculateItemDeliveryUnitRate(
      item,
      rates,
      scope
    );
    const lineFee = qty * unitRate;
    totalDeliveryFee += lineFee;

    const stateDisplayBuyer = cleanBuyerState || cleanSellerState || 'Selected State';
    const stateDisplaySeller = cleanSellerState || 'Seller State';
    const routeBadge =
      scope === 'in_state'
        ? `In State - ${stateDisplayBuyer}`
        : `Nationwide - ${stateDisplaySeller} to ${stateDisplayBuyer}`;

    const displayText = `${item.name} - Delivery: ₦${unitRate.toLocaleString('en-NG')} (${routeBadge})`;

    const line: CartItemDeliveryBreakdownLine = {
      key: item.key,
      productId: item.productId,
      name: item.name,
      qty,
      productType,
      bagWeight,
      rateLabel,
      scope,
      scopeLabel,
      unitRate,
      lineFee,
      sellerState: stateDisplaySeller,
      buyerState: stateDisplayBuyer,
      routeBadge,
      displayText,
    };
    lines.push(line);
    byKey[item.key] = line;
  }

  let summaryLabel = 'Per-item delivery';
  if (inStateCount > 0 && nationwideCount > 0) {
    summaryLabel = `${inStateCount} In State, ${nationwideCount} Nationwide`;
  } else if (inStateCount > 0) {
    summaryLabel = `In State - ${cleanBuyerState || 'Same State'}`;
  } else if (nationwideCount > 0) {
    summaryLabel = `Nationwide to ${cleanBuyerState || 'Your State'}`;
  }

  return {
    totalDeliveryFee,
    buyerState: cleanBuyerState,
    lines,
    byKey,
    inStateCount,
    nationwideCount,
    summaryLabel,
  };
}

// ============================================================================
// SHOP RIDERS (PocketBase collection: `shop_riders`)
// Fields: shop, name, phone, vehicleType, plateNumber, photo (optional), created
// ============================================================================

export interface ShopRider {
  id: string;
  shop: string;
  name: string;
  phone: string;
  vehicleType: RiderVehicleType;
  plateNumber?: string;
  photo?: string;
  created: string;
}

const SHOP_RIDERS_LOCAL_KEY = 'naznet_shop_riders_cache_v1';
const SHOP_RIDERS_TARGET_KEY = 'naznet_active_shop_riders_target_v1';

export interface ActiveShopRidersTarget {
  shopId: string;
  shopName: string;
  shopPhone?: string | null;
  shopLocation?: string | null;
  invoiceNumber?: string | null;
  escrowCode?: string | null;
  returnScreen?: string | null;
}

export function setActiveShopRidersTarget(target: ActiveShopRidersTarget): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SHOP_RIDERS_TARGET_KEY, JSON.stringify(target));
  } catch {
    // ignore
  }
}

export function getActiveShopRidersTarget(): ActiveShopRidersTarget | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SHOP_RIDERS_TARGET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.shopId) return null;
    return parsed as ActiveShopRidersTarget;
  } catch {
    return null;
  }
}

function normalizeVehicleType(raw?: string | null): RiderVehicleType {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean.includes('tipper')) return 'Tipper';
  if (clean.includes('trailer')) return 'Trailer';
  if (clean.includes('10 tyre') || clean.includes('10-tyre') || clean.includes('big truck') || clean === 'truck') {
    return 'Truck (10 Tyres)';
  }
  if (clean.includes('dyna')) return 'Dyna';
  if (clean.includes('canter')) return 'Canter';
  if (clean.includes('mini bus') || clean.includes('minibus') || clean.includes('van') || clean.includes('hiace') || clean.includes('koropy')) {
    return 'Mini Bus / Van';
  }
  if (clean.includes('pickup') || clean.includes('hilux') || clean.includes('mota') || clean.includes('car')) {
    return 'Pickup / Hilux';
  }
  if (clean.includes('okada') || clean.includes('bike') || clean.includes('motor')) {
    return 'Okada / Bike';
  }
  return 'Napep';
}

export function formatVehicleTypeLabel(vehicleType?: string | null): string {
  return normalizeVehicleType(vehicleType);
}

function mapPocketBaseRider(r: any): ShopRider {
  return {
    id: String(r?.id || ''),
    shop: String(r?.shop || r?.shop_id || ''),
    name: String(r?.name || ''),
    phone: String(r?.phone || ''),
    vehicleType: normalizeVehicleType(r?.vehicleType ?? r?.vehicle_type),
    plateNumber: r?.plateNumber || r?.plate_number ? String(r.plateNumber || r.plate_number) : '',
    photo: r?.photo || r?.photo_url ? String(r.photo || r.photo_url) : '',
    created: String(r?.created || r?.created_at || new Date().toISOString()),
  };
}

function readLocalRidersMap(): Record<string, ShopRider[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SHOP_RIDERS_LOCAL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalRidersForShop(shopId: string, riders: ShopRider[]): void {
  if (typeof window === 'undefined' || !shopId) return;
  try {
    const map = readLocalRidersMap();
    map[shopId] = riders;
    localStorage.setItem(SHOP_RIDERS_LOCAL_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export async function fetchShopRidersFromPocketBase(shopId: string): Promise<ShopRider[]> {
  const cleanShopId = String(shopId || '').trim();
  if (!cleanShopId) return [];

  const esc = escapePbFilterValue(cleanShopId);
  const localFallback = readLocalRidersMap()[cleanShopId] || [];

  try {
    const rows: any[] = await runPbRequest((client) =>
      client.collection('shop_riders').getFullList({
        filter: `shop = "${esc}"`,
        sort: '-created',
      })
    );
    const mapped = (Array.isArray(rows) ? rows : []).map(mapPocketBaseRider);
    writeLocalRidersForShop(cleanShopId, mapped);
    return mapped;
  } catch (err: any) {
    // Try alternate field name `shop_id` if schema uses snake_case
    const status = Number(err?.status ?? err?.response?.code ?? 0);
    if (status === 400) {
      try {
        const rows: any[] = await runPbRequest((client) =>
          client.collection('shop_riders').getFullList({
            filter: `shop_id = "${esc}"`,
            sort: '-created',
          })
        );
        const mapped = (Array.isArray(rows) ? rows : []).map(mapPocketBaseRider);
        writeLocalRidersForShop(cleanShopId, mapped);
        return mapped;
      } catch {
        return localFallback;
      }
    }
    return localFallback;
  }
}

export async function createShopRiderInPocketBase(input: {
  shop: string;
  name: string;
  phone: string;
  vehicleType: RiderVehicleType;
  plateNumber?: string;
  photo?: string;
}): Promise<{ success: boolean; rider?: ShopRider; error?: string }> {
  const cleanShop = String(input.shop || '').trim();
  const cleanName = String(input.name || '').trim();
  const cleanPhone = String(input.phone || '').trim();
  const cleanVehicle = normalizeVehicleType(input.vehicleType);
  const cleanPlate = String(input.plateNumber || '').trim();
  const cleanPhoto = String(input.photo || '').trim();

  if (!cleanShop || !cleanName || !cleanPhone) {
    return { success: false, error: 'Rider Name and Phone Number are required.' };
  }

  const candidatePayloads: Array<Record<string, any>> = [
    {
      shop: cleanShop,
      name: cleanName,
      phone: cleanPhone,
      vehicleType: cleanVehicle,
      plateNumber: cleanPlate || '',
      ...(cleanPhoto ? { photo: cleanPhoto } : {}),
    },
    {
      shop: cleanShop,
      name: cleanName,
      phone: cleanPhone,
      vehicleType: cleanVehicle,
      plateNumber: cleanPlate || '',
    },
    {
      shop_id: cleanShop,
      name: cleanName,
      phone: cleanPhone,
      vehicle_type: cleanVehicle,
      plate_number: cleanPlate || '',
    },
  ];

  for (const payload of candidatePayloads) {
    try {
      const created: any = await runPbRequest((client) =>
        client.collection('shop_riders').create(payload)
      );
      const rider = mapPocketBaseRider({
        ...created,
        shop: created?.shop || cleanShop,
        photo: created?.photo || cleanPhoto,
      });
      const existing = readLocalRidersMap()[cleanShop] || [];
      writeLocalRidersForShop(cleanShop, [rider, ...existing.filter((r) => r.id !== rider.id)]);
      return { success: true, rider };
    } catch (err: any) {
      const status = Number(err?.status ?? err?.response?.code ?? 0);
      if (status === 404) break;
    }
  }

  // Local fallback if PocketBase `shop_riders` collection is not yet provisioned
  const localRider: ShopRider = {
    id: `rider-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    shop: cleanShop,
    name: cleanName,
    phone: cleanPhone,
    vehicleType: cleanVehicle,
    plateNumber: cleanPlate,
    photo: cleanPhoto,
    created: new Date().toISOString(),
  };
  const existing = readLocalRidersMap()[cleanShop] || [];
  writeLocalRidersForShop(cleanShop, [localRider, ...existing]);
  return { success: true, rider: localRider };
}

export async function updateShopRiderInPocketBase(
  riderId: string,
  shopId: string,
  updates: {
    name: string;
    phone: string;
    vehicleType: RiderVehicleType;
    plateNumber?: string;
    photo?: string;
  }
): Promise<{ success: boolean; rider?: ShopRider; error?: string }> {
  const cleanId = String(riderId || '').trim();
  const cleanShop = String(shopId || '').trim();
  const cleanName = String(updates.name || '').trim();
  const cleanPhone = String(updates.phone || '').trim();
  const cleanVehicle = normalizeVehicleType(updates.vehicleType);
  const cleanPlate = String(updates.plateNumber || '').trim();
  const cleanPhoto = String(updates.photo || '').trim();

  if (!cleanId || !cleanName || !cleanPhone) {
    return { success: false, error: 'Rider Name and Phone Number are required.' };
  }

  if (!cleanId.startsWith('rider-')) {
    const candidatePayloads: Array<Record<string, any>> = [
      {
        name: cleanName,
        phone: cleanPhone,
        vehicleType: cleanVehicle,
        plateNumber: cleanPlate,
        ...(cleanPhoto ? { photo: cleanPhoto } : {}),
      },
      {
        name: cleanName,
        phone: cleanPhone,
        vehicleType: cleanVehicle,
        plateNumber: cleanPlate,
      },
      {
        name: cleanName,
        phone: cleanPhone,
        vehicle_type: cleanVehicle,
        plate_number: cleanPlate,
      },
    ];

    for (const payload of candidatePayloads) {
      try {
        const updated: any = await runPbRequest((client) =>
          client.collection('shop_riders').update(cleanId, payload)
        );
        const rider = mapPocketBaseRider({
          ...updated,
          shop: updated?.shop || cleanShop,
          photo: updated?.photo || cleanPhoto,
        });
        const existing = readLocalRidersMap()[cleanShop] || [];
        writeLocalRidersForShop(
          cleanShop,
          existing.map((r) => (r.id === cleanId ? rider : r))
        );
        return { success: true, rider };
      } catch (err: any) {
        const status = Number(err?.status ?? err?.response?.code ?? 0);
        if (status === 404) break;
      }
    }
  }

  const existing = readLocalRidersMap()[cleanShop] || [];
  const prev = existing.find((r) => r.id === cleanId);
  const updatedLocal: ShopRider = {
    id: cleanId,
    shop: cleanShop,
    name: cleanName,
    phone: cleanPhone,
    vehicleType: cleanVehicle,
    plateNumber: cleanPlate,
    photo: cleanPhoto || prev?.photo || '',
    created: prev?.created || new Date().toISOString(),
  };
  writeLocalRidersForShop(
    cleanShop,
    existing.map((r) => (r.id === cleanId ? updatedLocal : r))
  );
  return { success: true, rider: updatedLocal };
}

export async function deleteShopRiderFromPocketBase(
  riderId: string,
  shopId: string
): Promise<{ success: boolean; error?: string }> {
  const cleanId = String(riderId || '').trim();
  const cleanShop = String(shopId || '').trim();
  if (!cleanId) return { success: false, error: 'Missing rider ID' };

  if (!cleanId.startsWith('rider-')) {
    try {
      await runPbRequest((client) => client.collection('shop_riders').delete(cleanId));
    } catch {
      // ignore if already deleted or local-only
    }
  }

  if (cleanShop) {
    const existing = readLocalRidersMap()[cleanShop] || [];
    writeLocalRidersForShop(
      cleanShop,
      existing.filter((r) => r.id !== cleanId)
    );
  }

  return { success: true };
}

export function buildRiderWhatsAppUrl(params: {
  phone: string;
  riderName: string;
  shopName?: string;
  invoiceNumber?: string | null;
}): string {
  const digits = String(params.phone || '').replace(/\D/g, '');
  const intl =
    digits.startsWith('234')
      ? digits
      : digits.startsWith('0')
      ? `234${digits.slice(1)}`
      : digits;

  const msgParts = [
    `Assalamu Alaikum ${params.riderName},`,
    params.shopName ? `I just bought items from ${params.shopName} on Naznet Market` : 'I need delivery from Naznet Market',
    params.invoiceNumber ? `(Invoice ${params.invoiceNumber}).` : '.',
    'Please let me know your delivery charge and availability.',
  ];
  return `https://wa.me/${intl}?text=${encodeURIComponent(msgParts.join(' '))}`;
}

// ============================================================================
// NAZNET ADMIN WALLET / DELIVERY EARNINGS (PocketBase `naznet_earnings` / `admin_wallet`)
// Delivery fee for Option 1 ("Naznet Delivery") goes directly to Naznet, NEVER to the shop.
// ============================================================================

export interface NaznetDeliveryEarning {
  id: string;
  order: string;
  deliveryFee: number;
  deliveryOption: InvoiceDeliveryOption;
  shop: string;
  shopName: string;
  customer: string;
  customerName: string;
  itemsSubtotal: number;
  totalPaid: number;
  created: string;
}

export const NAZNET_EARNINGS_STORAGE_KEY = 'naznet_delivery_earnings_v1';
export const NAZNET_EARNINGS_UPDATED_EVENT = 'naznet_delivery_earnings_updated';

function readLocalNaznetEarnings(): NaznetDeliveryEarning[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(NAZNET_EARNINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalNaznetEarnings(list: NaznetDeliveryEarning[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(NAZNET_EARNINGS_STORAGE_KEY, JSON.stringify(list.slice(0, 500)));
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NAZNET_EARNINGS_UPDATED_EVENT));
  }
}

function mapPocketBaseEarningRow(row: any): NaznetDeliveryEarning {
  const deliveryFee = Math.max(
    0,
    Number(row?.deliveryFee ?? row?.delivery_fee ?? row?.amount ?? 0) || 0
  );
  const itemsSubtotal = Math.max(
    0,
    Number(row?.itemsSubtotal ?? row?.items_subtotal ?? row?.subtotal ?? 0) || 0
  );
  const totalPaid = Math.max(
    deliveryFee + itemsSubtotal,
    Number(row?.totalPaid ?? row?.total_paid ?? row?.grand_total ?? 0) || 0
  );
  const rawOption = row?.deliveryOption ?? row?.delivery_option ?? 'naznet_delivery';
  return {
    id: String(row?.id || `ne-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    order: String(row?.order || row?.order_id || row?.invoice_number || row?.order_number || '').trim(),
    deliveryFee,
    deliveryOption: normalizeDeliveryOption(rawOption, deliveryFee),
    shop: String(row?.shop || row?.shop_id || '').trim(),
    shopName: String(row?.shopName || row?.shop_name || row?.store_name || 'Naznet Shop').trim(),
    customer: String(row?.customer || row?.customer_id || row?.buyer_id || '').trim(),
    customerName: String(row?.customerName || row?.customer_name || row?.buyer_name || 'Customer').trim(),
    itemsSubtotal,
    totalPaid,
    created: String(row?.created || row?.created_at || new Date().toISOString()),
  };
}

export function formatClaimSplitConfirmation(itemsSubtotal: number, deliveryFee: number): string {
  const cleanItems = Math.max(0, Number(itemsSubtotal) || 0);
  const cleanDelivery = Math.max(0, Number(deliveryFee) || 0);
  if (cleanDelivery > 0) {
    return `You will receive ₦${cleanItems.toLocaleString('en-NG')} (Items only). Delivery Fee ₦${cleanDelivery.toLocaleString('en-NG')} goes to Naznet`;
  }
  return `You will receive ₦${cleanItems.toLocaleString('en-NG')} (Items only).`;
}

/**
 * Record a Naznet Delivery Fee earning into PocketBase (`naznet_earnings`, fallback `admin_wallet`)
 * immediately when customer pays for Option 1 (Naznet Delivery).
 * Option 2 (Pickup) and Option 3 (Contact Shop's Riders) NEVER record a delivery earning.
 */
export async function recordNaznetDeliveryEarning(params: {
  order: string;
  deliveryFee: number;
  deliveryOption: InvoiceDeliveryOption | string;
  shop?: string | null;
  shopName?: string | null;
  customer?: string | null;
  customerName?: string | null;
  itemsSubtotal?: number;
  totalPaid?: number;
}): Promise<{ success: boolean; savedToPocketBase: boolean; earning?: NaznetDeliveryEarning }> {
  const normalizedOpt = normalizeDeliveryOption(params.deliveryOption, params.deliveryFee);
  const fee = Math.max(0, Number(params.deliveryFee) || 0);
  if (normalizedOpt !== 'naznet_delivery' || fee <= 0) {
    return { success: true, savedToPocketBase: false };
  }

  const orderRef = String(params.order || '').trim();
  const shopId = String(params.shop || '').trim();
  const shopName = String(params.shopName || 'Naznet Shop').trim();
  const customerId = String(params.customer || '').trim();
  const customerName = String(params.customerName || 'Customer').trim();
  const itemsSubtotal = Math.max(0, Number(params.itemsSubtotal) || 0);
  const totalPaid = Math.max(itemsSubtotal + fee, Number(params.totalPaid) || 0);
  const createdIso = new Date().toISOString();

  // Dedupe guard in local cache by orderRef
  const existingLocal = readLocalNaznetEarnings();
  if (orderRef && existingLocal.some((e) => e.order.toUpperCase() === orderRef.toUpperCase())) {
    return {
      success: true,
      savedToPocketBase: false,
      earning: existingLocal.find((e) => e.order.toUpperCase() === orderRef.toUpperCase()),
    };
  }

  const collectionsToTry = ['naznet_earnings', 'admin_wallet'];
  const payloadVariants: Array<Record<string, any>> = [
    {
      order: orderRef,
      deliveryFee: fee,
      deliveryOption: 'naznet_delivery',
      shop: shopId || undefined,
      shopName,
      customer: customerId || undefined,
      customerName,
      itemsSubtotal,
      totalPaid,
    },
    {
      order: orderRef,
      deliveryFee: fee,
      deliveryOption: 'naznet_delivery',
      shop: shopId || undefined,
      customer: customerId || undefined,
    },
    {
      order: orderRef,
      delivery_fee: fee,
      delivery_option: 'naznet_delivery',
      shop: shopId || undefined,
      shop_name: shopName,
      customer: customerId || undefined,
      customer_name: customerName,
      items_subtotal: itemsSubtotal,
      total_paid: totalPaid,
    },
    {
      order_id: orderRef,
      amount: fee,
      type: 'delivery_fee',
      shop_id: shopId || undefined,
      customer_id: customerId || undefined,
    },
  ];

  for (const colName of collectionsToTry) {
    let colMissing = false;
    for (const rawPayload of payloadVariants) {
      const cleanPayload: Record<string, any> = {};
      Object.entries(rawPayload).forEach(([k, v]) => {
        if (v !== undefined && v !== '') cleanPayload[k] = v;
      });
      try {
        const created: any = await runPbRequest((client) =>
          client.collection(colName).create(cleanPayload)
        );
        const mapped = mapPocketBaseEarningRow({
          ...created,
          order: created?.order || orderRef,
          deliveryFee: created?.deliveryFee ?? created?.delivery_fee ?? fee,
          deliveryOption: 'naznet_delivery',
          shop: created?.shop || shopId,
          shopName: created?.shopName || created?.shop_name || shopName,
          customer: created?.customer || customerId,
          customerName: created?.customerName || created?.customer_name || customerName,
          itemsSubtotal: created?.itemsSubtotal ?? itemsSubtotal,
          totalPaid: created?.totalPaid ?? totalPaid,
        });
        writeLocalNaznetEarnings([
          mapped,
          ...existingLocal.filter((e) => e.id !== mapped.id && e.order.toUpperCase() !== orderRef.toUpperCase()),
        ]);
        return { success: true, savedToPocketBase: true, earning: mapped };
      } catch (err: any) {
        const status = Number(err?.status ?? err?.response?.code ?? 0);
        if (status === 404) {
          colMissing = true;
          break;
        }
      }
    }
    if (colMissing) continue;
  }

  // Fallback local persistence so Admin always sees the delivery earning immediately
  const localEarning: NaznetDeliveryEarning = {
    id: `ne-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    order: orderRef || `ORD-${Date.now().toString().slice(-6)}`,
    deliveryFee: fee,
    deliveryOption: 'naznet_delivery',
    shop: shopId,
    shopName,
    customer: customerId,
    customerName,
    itemsSubtotal,
    totalPaid,
    created: createdIso,
  };
  writeLocalNaznetEarnings([localEarning, ...existingLocal]);
  return { success: true, savedToPocketBase: false, earning: localEarning };
}

/**
 * Fetch all Naznet Delivery Earnings from PocketBase (`naznet_earnings` / `admin_wallet`),
 * merged with any paid Naznet Delivery invoices/orders and local cache (deduped by order ref).
 */
export async function fetchNaznetDeliveryEarnings(): Promise<{
  earnings: NaznetDeliveryEarning[];
  totalDeliveryEarnings: number;
  fromPocketBase: boolean;
}> {
  const byOrderKey = new Map<string, NaznetDeliveryEarning>();
  let fromPocketBase = false;

  const upsert = (item: NaznetDeliveryEarning) => {
    if (!item || item.deliveryFee <= 0 || item.deliveryOption !== 'naznet_delivery') return;
    const key = (item.order || item.id).trim().toUpperCase();
    if (!key) return;
    const prev = byOrderKey.get(key);
    if (!prev) {
      byOrderKey.set(key, item);
    } else {
      byOrderKey.set(key, {
        ...prev,
        ...item,
        shopName:
          item.shopName && item.shopName !== 'Naznet Shop'
            ? item.shopName
            : prev.shopName,
        customerName:
          item.customerName && item.customerName !== 'Customer'
            ? item.customerName
            : prev.customerName,
        itemsSubtotal: item.itemsSubtotal || prev.itemsSubtotal,
        totalPaid: item.totalPaid || prev.totalPaid,
      });
    }
  };

  // 1. Primary PocketBase collections: naznet_earnings -> admin_wallet
  for (const colName of ['naznet_earnings', 'admin_wallet']) {
    try {
      const records: any[] = await runPbRequest((client) =>
        client.collection(colName).getFullList({ sort: '-created' })
      );
      if (Array.isArray(records) && records.length > 0) {
        fromPocketBase = true;
        records.forEach((row) => upsert(mapPocketBaseEarningRow(row)));
      }
    } catch {
      // try next collection
    }
  }

  // 2. Also scan paid/completed PocketBase `invoices` & `orders` with Naznet Delivery fee > 0
  //    (ensures Admin sees every paid Naznet Delivery order even if `naznet_earnings` collection wasn't created yet)
  try {
    const invRows: any[] = await runPbRequest((client) =>
      client.collection('invoices').getFullList({ sort: '-created', perPage: 200 })
    );
    (invRows || []).forEach((row) => {
      const st = String(row?.status || '').toLowerCase();
      const escSt = String(row?.escrow_status || '').toLowerCase();
      if (st === 'draft' || st === 'unpaid' || st === 'cancelled' || escSt === 'refunded' || escSt === 'cancelled') {
        return;
      }
      const fee = Math.max(0, Number(row?.delivery_fee ?? row?.deliveryFee ?? 0) || 0);
      const opt = normalizeDeliveryOption(row?.deliveryOption ?? row?.delivery_type, fee);
      if (opt !== 'naznet_delivery' || fee <= 0) return;
      const grand = Math.max(0, Number(row?.grand_total ?? 0) || 0);
      const sub = Math.max(0, grand - fee);
      upsert({
        id: `inv-${String(row.id)}`,
        order: String(row?.invoice_number || row?.id || ''),
        deliveryFee: fee,
        deliveryOption: 'naznet_delivery',
        shop: String(row?.shop_id || ''),
        shopName: String(row?.shop_name || 'Naznet Shop'),
        customer: String(row?.buyer_id || ''),
        customerName: String(row?.buyer_name || 'Customer'),
        itemsSubtotal: sub,
        totalPaid: grand,
        created: String(row?.created || row?.created_at || new Date().toISOString()),
      });
      fromPocketBase = true;
    });
  } catch {
    // non-blocking
  }

  try {
    const ordRows: any[] = await runPbRequest((client) =>
      client.collection('orders').getFullList({ sort: '-created', perPage: 200 })
    );
    (ordRows || []).forEach((row) => {
      const st = String(row?.status || '').toLowerCase();
      const escSt = String(row?.escrow_status || '').toLowerCase();
      if (st.includes('cancel') || st === 'refunded' || escSt === 'refunded' || escSt === 'cancelled') {
        return;
      }
      const firstIt = Array.isArray(row?.items) && row.items.length > 0 ? row.items[0] : null;
      const fee = Math.max(
        0,
        Number(
          row?.deliveryFee ??
            row?.delivery_fee ??
            firstIt?.deliveryFee ??
            firstIt?.delivery_fee ??
            firstIt?.transport?.delivery_fee ??
            0
        ) || 0
      );
      const opt = normalizeDeliveryOption(
        row?.deliveryOption ?? row?.delivery_option ?? row?.delivery_type ?? firstIt?.deliveryOption ?? firstIt?.transport?.delivery_option,
        fee
      );
      if (opt !== 'naznet_delivery' || fee <= 0) return;
      const totalPaid = Math.max(0, Number(row?.total_amount ?? row?.total ?? 0) || 0);
      const itemsSubtotal = Math.max(0, totalPaid - fee);
      const orderRef = String(row?.invoice_number || row?.order_number || row?.id || '');
      upsert({
        id: `ord-${String(row.id)}`,
        order: orderRef,
        deliveryFee: fee,
        deliveryOption: 'naznet_delivery',
        shop: String(row?.shop_id || firstIt?.shop_id || ''),
        shopName: String(row?.store_name || firstIt?.shop_name || 'Naznet Shop'),
        customer: String(row?.buyer_id || row?.user_id || ''),
        customerName: String(row?.customer_name || firstIt?.buyer_name || 'Customer'),
        itemsSubtotal,
        totalPaid,
        created: String(row?.created || row?.created_at || new Date().toISOString()),
      });
      fromPocketBase = true;
    });
  } catch {
    // non-blocking
  }

  // 3. Merge local cache
  readLocalNaznetEarnings().forEach((item) => upsert(item));

  const earnings = Array.from(byOrderKey.values()).sort(
    (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
  );
  const totalDeliveryEarnings = earnings.reduce((sum, e) => sum + Math.max(0, Number(e.deliveryFee) || 0), 0);

  return { earnings, totalDeliveryEarnings, fromPocketBase };
}

