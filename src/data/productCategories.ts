export const NAZNET_MARKET_CATEGORIES = [
  'Phones & Accessories',
  'Clothes & Fashion',
  'Electronics & Power',
  'Foodstuffs & Provisions',
  'Vehicles & Spare Parts',
  'Appliances & Solar',
  'Beauty & Cosmetics',
  'General Merchandise',
] as const;

export type NaznetMarketCategory = (typeof NAZNET_MARKET_CATEGORIES)[number];

export interface ProductCategoryDef {
  name: NaznetMarketCategory;
  subCategories: string[];
  isService?: boolean;
  allowsCustomCategory?: boolean;
  accentHex: string;
  emojiLabel: string;
}

export const NIGERIA_PRODUCT_CATEGORIES: ProductCategoryDef[] = [
  {
    name: 'Phones & Accessories',
    subCategories: [
      'Smartphones',
      'Feature Phones',
      'Phone Accessories',
      'Chargers & Cables',
      'Earphones & Earbuds',
      'Phone Cases & Screen Guards',
      'Power Banks',
      'Smartwatches',
    ],
    accentHex: '#7C3AED',
    emojiLabel: '📱',
  },
  {
    name: 'Clothes & Fashion',
    subCategories: [
      'Men Wear',
      'Women Wear',
      'Children Wear',
      'Ankara & Fabrics',
      'Kaftan / Native Wear',
      'Hijab / Abaya',
      'Shoes & Sneakers',
      'Bags & Wallets',
      'Watches & Jewelry',
      'Caps / Hats',
    ],
    accentHex: '#EC4899',
    emojiLabel: '👗',
  },
  {
    name: 'Electronics & Power',
    subCategories: [
      'TV & Decoders',
      'Laptops & Computers',
      'Audio & Speakers',
      'Generators & Stabilizers',
      'Electrical Wires & Fittings',
      'CCTV & Security',
      'Gaming & Gadgets',
    ],
    accentHex: '#F97316',
    emojiLabel: '📺',
  },
  {
    name: 'Foodstuffs & Provisions',
    subCategories: [
      'Rice',
      'Flour & Semovita',
      'Beans & Grains',
      'Garri & Yam',
      'Cooking Oil & Palm Oil',
      'Sugar & Salt',
      'Milk & Beverages',
      'Noodles & Spaghetti',
      'Seasoning & Spices',
      'Provisions & Canned Food',
      'Farm Produce',
    ],
    accentHex: '#10B981',
    emojiLabel: '🌾',
  },
  {
    name: 'Vehicles & Spare Parts',
    subCategories: [
      'Cars & Trucks',
      'Motorcycles & Tricycles (Napep)',
      'Tyres & Tubes',
      'Engine & Brake Parts',
      'Car Batteries & Oils',
      'Auto Accessories',
    ],
    accentHex: '#EF4444',
    emojiLabel: '🚗',
  },
  {
    name: 'Appliances & Solar',
    subCategories: [
      'Solar Panels & Inverters',
      'Solar Batteries & Kits',
      'Fridges & Freezers',
      'Air Conditioners & Fans',
      'Cookers & Microwaves',
      'Blenders, Kettles & Irons',
      'Washing Machines',
      'Kitchenware & Appliances',
    ],
    accentHex: '#8B5CF6',
    emojiLabel: '☀️',
  },
  {
    name: 'Beauty & Cosmetics',
    subCategories: [
      'Skin Care & Lotions',
      'Hair Care & Wigs',
      'Makeup & Cosmetics',
      'Perfumes & Deodorants',
      'Soaps & Body Wash',
      'Personal Care',
    ],
    accentHex: '#DB2777',
    emojiLabel: '💄',
  },
  {
    name: 'General Merchandise',
    subCategories: [
      'General Goods',
      'Wholesale Lots',
      'Household Items',
      'Office & School Supplies',
      'Building & Hardware',
    ],
    accentHex: '#AF2EBF',
    emojiLabel: '🛍️',
  },
];

const FOODSTUFF_PRODUCT_KEYWORDS = [
  'rice',
  'flour',
  'semovita',
  'semolina',
  'wheat',
  'garri',
  'beans',
  'spaghetti',
  'macaroni',
  'pasta',
  'noodle',
  'indomie',
  'sugar',
  'salt',
  'onga',
  'maggi',
  'knorr',
  'groundnut oil',
  'palm oil',
  'vegetable oil',
  'cooking oil',
  'soya oil',
  'kings oil',
  'mamador',
  'devon',
  'mama gold',
  'golden penny',
  'honeywell',
  'dangote flour',
  'dangote sugar',
  'bua flour',
  'bua rice',
  'bua sugar',
  'big bull',
  'caprice',
  'royal stallion',
  'maize',
  'millet',
  'sorghum',
  'guinea corn',
  'yam',
  'cassava',
  'tomato paste',
  'tin tomato',
  'sardine',
  'milk',
  'peak',
  'dano',
  'milo',
  'bournvita',
  'ovaltine',
  'cornflakes',
  'custard',
  'oats',
  'honey',
  'crayfish',
  'dried fish',
  'stockfish',
  'spices',
  'seasoning',
  'provision',
  'grocery',
  'groceries',
  'foodstuff',
  'tuwo',
  'masa',
  'elubo',
];

const PHONE_PRODUCT_KEYWORDS = [
  'tecno',
  'infinix',
  'iphone',
  'samsung galaxy',
  'redmi',
  'xiaomi',
  'itel',
  'oppo',
  'vivo',
  'realme',
  'huawei',
  'nokia',
  'oraimo',
  'smartphone',
  'android phone',
  'phone',
  'power bank',
  'powerbank',
  'earbuds',
  'earpods',
  'airpods',
  'phone charger',
  'fast charger',
  'type-c cable',
  'usb cable',
  'screen guard',
  'phone case',
  'phone pouch',
  'smartwatch',
];

const APPLIANCE_SOLAR_KEYWORDS = [
  'solar',
  'inverter',
  'tubular battery',
  'lithium battery',
  'fridge',
  'refrigerator',
  'freezer',
  'blender',
  'microwave',
  'electric kettle',
  'pressing iron',
  'steam iron',
  'gas cooker',
  'washing machine',
  'air conditioner',
  'standing fan',
  'rechargeable fan',
  'teapot',
  'flask',
  'dispenser',
  'cooker',
];

const ELECTRONICS_POWER_KEYWORDS = [
  'television',
  'smart tv',
  'led tv',
  'generator',
  'stabilizer',
  'laptop',
  'desktop',
  'printer',
  'monitor',
  'keyboard',
  'decoder',
  'dstv',
  'gotv',
  'speaker',
  'soundbar',
  'home theatre',
  'cctv',
  'extension box',
];

const CLOTHES_FASHION_KEYWORDS = [
  'kaftan',
  'shadda',
  'atamfa',
  'ankara',
  'lace fabric',
  'abaya',
  'hijab',
  'jalabiya',
  'shirt',
  't-shirt',
  'trouser',
  'jeans',
  'dress',
  'gown',
  'sneaker',
  'shoe',
  'sandal',
  'slipper',
  'handbag',
  'cap',
  'zanna bukar',
  'fashion',
  'cloth',
];

const VEHICLE_PARTS_KEYWORDS = [
  'toyota',
  'honda',
  'lexus',
  'mercedes',
  'camry',
  'corolla',
  'hilux',
  'motorcycle',
  'tricycle',
  'napep',
  'keke',
  'tyre',
  'tire',
  'brake pad',
  'engine oil',
  'spare part',
  'car battery',
  'shock absorber',
  'headlamp',
];

const BEAUTY_COSMETICS_KEYWORDS = [
  'perfume',
  'body spray',
  'lotion',
  'body cream',
  'face cream',
  'sunscreen',
  'serum',
  'lipstick',
  'makeup',
  'foundation',
  'mascara',
  'cosmetic',
  'shampoo',
  'conditioner',
  'hair oil',
  'wig',
  'weave',
  'pomade',
  'turaren wuta',
  'khumra',
  'humra',
  'deodorant',
  'nivea',
];

function includesKeyword(text: string, keywords: string[]): boolean {
  if (!text) return false;
  return keywords.some((kw) => {
    if (kw.includes(' ')) return text.includes(kw);
    const re = new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?([^a-z0-9]|$)`, 'i');
    return re.test(text);
  });
}

function inferCategoryFromProductName(productName?: string | null): NaznetMarketCategory | null {
  const lower = String(productName || '').trim().toLowerCase();
  if (!lower) return null;

  if (includesKeyword(lower, FOODSTUFF_PRODUCT_KEYWORDS)) return 'Foodstuffs & Provisions';
  if (includesKeyword(lower, PHONE_PRODUCT_KEYWORDS)) return 'Phones & Accessories';
  if (includesKeyword(lower, APPLIANCE_SOLAR_KEYWORDS)) return 'Appliances & Solar';
  if (includesKeyword(lower, ELECTRONICS_POWER_KEYWORDS)) return 'Electronics & Power';
  if (includesKeyword(lower, CLOTHES_FASHION_KEYWORDS)) return 'Clothes & Fashion';
  if (includesKeyword(lower, VEHICLE_PARTS_KEYWORDS)) return 'Vehicles & Spare Parts';
  if (includesKeyword(lower, BEAUTY_COSMETICS_KEYWORDS)) return 'Beauty & Cosmetics';
  return null;
}

function mapRawCategoryLabel(raw?: string | null): NaznetMarketCategory | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;

  // Exact canonical matches
  const exact = NAZNET_MARKET_CATEGORIES.find((c) => c.toLowerCase() === s);
  if (exact) return exact;

  // Generic / uncategorized labels -> return null so name/shop inference runs first
  if (
    s === 'general merchandise / others' ||
    s === 'general merchandise/others' ||
    s === 'general' ||
    s === 'others' ||
    s === 'other' ||
    s === 'market shop' ||
    s === 'all'
  ) {
    return null;
  }

  // Phones & Accessories aliases
  if (
    s === 'phone/acce' ||
    s.includes('phone') ||
    s.includes('mobile') ||
    s.includes('gsm') ||
    s.includes('handset')
  ) {
    return 'Phones & Accessories';
  }

  // Foodstuffs & Provisions aliases
  if (
    s.includes('food') ||
    s.includes('provision') ||
    s.includes('grocer') ||
    s.includes('farm') ||
    s.includes('grain') ||
    s.includes('rice') ||
    s.includes('flour') ||
    s.includes('agri') ||
    s.includes('produce') ||
    s.includes('poultry') ||
    s.includes('fish')
  ) {
    return 'Foodstuffs & Provisions';
  }

  // Clothes & Fashion aliases
  if (
    s.includes('cloth') ||
    s.includes('fashion') ||
    s.includes('wear') ||
    s.includes('apparel') ||
    s.includes('fabric') ||
    s.includes('textile') ||
    s.includes('garment') ||
    s.includes('shoe') ||
    s.includes('baby') ||
    s.includes('sport')
  ) {
    return 'Clothes & Fashion';
  }

  // Vehicles & Spare Parts aliases
  if (
    s.includes('vehicle') ||
    s.includes('spare part') ||
    s.includes('auto') ||
    s.includes('car') ||
    s.includes('motor') ||
    s.includes('tricycle') ||
    s.includes('truck')
  ) {
    return 'Vehicles & Spare Parts';
  }

  // Appliances & Solar aliases
  if (
    s.includes('appliance') ||
    s.includes('solar') ||
    s.includes('inverter') ||
    s.includes('kitchen') ||
    s.includes('home appliance')
  ) {
    return 'Appliances & Solar';
  }

  // Electronics & Power aliases
  if (
    s.includes('electronic') ||
    s.includes('power') ||
    s.includes('computer') ||
    s.includes('laptop') ||
    s.includes('electrical') ||
    s.includes('gadget')
  ) {
    return 'Electronics & Power';
  }

  // Beauty & Cosmetics aliases
  if (
    s.includes('beauty') ||
    s.includes('cosmetic') ||
    s.includes('skin') ||
    s.includes('makeup') ||
    s.includes('perfume') ||
    s.includes('salon') ||
    s.includes('hair')
  ) {
    return 'Beauty & Cosmetics';
  }

  if (s.includes('general') || s.includes('merchandise') || s.includes('wholesale')) {
    return 'General Merchandise';
  }

  return null;
}

/**
 * Normalizes any product or shop category string into one of the EXACT 8 Naznet Market categories.
 * Also fixes existing misclassified products (e.g. Rice / Flour -> Foodstuffs & Provisions,
 * TECNO P30 -> Phones & Accessories) so foodstuffs never stay under General Merchandise.
 */
export function normalizeMarketCategory(
  rawCategory?: string | null,
  productName?: string | null,
  shopCategory?: string | null
): NaznetMarketCategory {
  const mappedRaw = mapRawCategoryLabel(rawCategory);
  const inferredFromName = inferCategoryFromProductName(productName);

  // Never keep Foodstuffs (Rice, Flour, etc.) or Phones (TECNO P30, etc.) under General Merchandise
  // or under a wrong legacy category like Appliances/Solar or Phone/Acce.
  if (inferredFromName === 'Foodstuffs & Provisions') {
    if (!mappedRaw || mappedRaw === 'General Merchandise' || mappedRaw === 'Appliances & Solar') {
      return 'Foodstuffs & Provisions';
    }
  }
  if (inferredFromName === 'Phones & Accessories') {
    if (!mappedRaw || mappedRaw === 'General Merchandise' || mappedRaw === 'Electronics & Power') {
      return 'Phones & Accessories';
    }
  }

  // If raw category is explicit & non-generic (not General Merchandise), use it
  if (mappedRaw && mappedRaw !== 'General Merchandise') {
    return mappedRaw;
  }

  // If raw was missing or General Merchandise / Others, infer from product name first
  if (inferredFromName) {
    return inferredFromName;
  }

  // Next, try the shop's registered category
  const mappedShop = mapRawCategoryLabel(shopCategory);
  if (mappedShop) {
    return mappedShop;
  }

  return 'General Merchandise';
}

export const POPULAR_NIGERIA_BRANDS: string[] = [
  'Samsung',
  'Apple',
  'Infinix',
  'Tecno',
  'Xiaomi / Redmi',
  'Itel',
  'Oraimo',
  'HP',
  'Dell',
  'Lenovo',
  'Dangote',
  'BUA',
  'Mama Gold',
  'Golden Penny',
  'Honeywell',
  'Nike',
  'Adidas',
  'Hisense',
  'LG',
  'Sony',
  'Haier Thermocool',
  'Binatone',
  'Scanfrost',
  'Nexus',
  'Luminous',
  'Toyota',
  'Honda',
  'Bajaj',
  'TVS',
  'Nivea',
  'Generic / Unbranded',
];

export const PRODUCT_SIZE_CHIPS: string[] = [
  'S',
  'M',
  'L',
  'XL',
  'XXL',
  '40',
  '42',
  '43',
  '44',
  '500g',
  '1kg',
  '5kg',
  '25kg',
  '50kg Bag',
];

export interface ProductColorOption {
  name: string;
  hex: string;
  isMulti?: boolean;
}

export const PRODUCT_COLOR_OPTIONS: ProductColorOption[] = [
  { name: 'Black', hex: '#111827' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Red', hex: '#EF4444' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Green', hex: '#16A34A' },
  { name: 'Yellow', hex: '#EAB308' },
  { name: 'Brown', hex: '#78350F' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Purple', hex: '#9333EA' },
  { name: 'Gold', hex: '#D97706' },
  { name: 'Silver', hex: '#9CA3AF' },
  { name: 'Multi', hex: 'conic-gradient(#ef4444, #eab308, #22c55e, #3b82f6, #a855f7, #ef4444)', isMulti: true },
];

export const WARRANTY_OPTIONS: string[] = [
  'No Warranty',
  '7 Days',
  '1 Month',
  '3 Months',
  '6 Months',
  '1 Year',
  '2 Years',
];

export function getSubCategoriesForCategory(categoryName: string): string[] {
  const canonical = normalizeMarketCategory(categoryName);
  const found = NIGERIA_PRODUCT_CATEGORIES.find((c) => c.name === canonical);
  if (found) return found.subCategories;
  return ['General Goods', 'Wholesale Lots', 'Household Items'];
}

export function isServiceCategory(categoryName?: string): boolean {
  return String(categoryName || '').trim().toLowerCase() === 'services';
}

export function getCategoryPlaceholderImage(categoryName?: string): string {
  const canonical = normalizeMarketCategory(categoryName);
  const lower = canonical.toLowerCase();
  const match = NIGERIA_PRODUCT_CATEGORIES.find((c) => c.name === canonical);
  const label = canonical.replace(/&/g, 'and').slice(0, 26);
  const accent = match?.accentHex || '#AF2EBF';

  // Category-specific crisp SVG icon paths (white stroke, zero external network dependency)
  let iconSvg = `<rect x="44" y="34" width="32" height="36" rx="4" stroke="white" stroke-width="3" fill="none"/><path d="M52 34v-4a8 8 0 0116 0v4" stroke="white" stroke-width="3" fill="none"/>`;
  if (lower.includes('phone')) {
    iconSvg = `<rect x="46" y="28" width="28" height="48" rx="5" stroke="white" stroke-width="3" fill="none"/><circle cx="60" cy="69" r="2.2" fill="white"/><line x1="55" y1="33" x2="65" y2="33" stroke="white" stroke-width="2.5" stroke-linecap="round"/>`;
  } else if (lower.includes('cloth') || lower.includes('fashion')) {
    iconSvg = `<path d="M44 34l8-4h16l8 4 8 10-8 6-4-4v24H48V46l-4 4-8-6 8-10z" stroke="white" stroke-width="2.8" fill="none" stroke-linejoin="round"/>`;
  } else if (lower.includes('electronic') || lower.includes('power') || lower.includes('solar') || lower.includes('appliance')) {
    iconSvg = `<path d="M62 28L44 54h14l-2 20 18-26H60l2-20z" stroke="white" stroke-width="3" fill="none" stroke-linejoin="round"/>`;
  } else if (lower.includes('food') || lower.includes('provision')) {
    iconSvg = `<path d="M60 72V44M60 54c-10 0-16-8-16-18 10 0 16 8 16 18zm0-6c10 0 16-8 16-18-10 0-16 8-16 18z" stroke="white" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else if (lower.includes('vehicle') || lower.includes('spare')) {
    iconSvg = `<path d="M36 56l6-14h36l6 14v12H36V56z" stroke="white" stroke-width="3" fill="none" stroke-linejoin="round"/><circle cx="46" cy="68" r="4" fill="white"/><circle cx="74" cy="68" r="4" fill="white"/>`;
  } else if (lower.includes('beauty') || lower.includes('cosmetic')) {
    iconSvg = `<path d="M60 30l6 14 14 6-14 6-6 14-6-14-14-6 14-6 6-14z" stroke="white" stroke-width="3" fill="none" stroke-linejoin="round"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1E0B3B"/>
        <stop offset="100%" stop-color="${accent}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="300" fill="url(#g)"/>
    <g transform="translate(140,70)">${iconSvg}</g>
    <text x="200" y="218" text-anchor="middle" fill="#FFFFFF" font-family="system-ui,sans-serif" font-size="18" font-weight="700">${label}</text>
    <text x="200" y="244" text-anchor="middle" fill="#FDE68A" font-family="system-ui,sans-serif" font-size="12" font-weight="600">Naznet Market</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
