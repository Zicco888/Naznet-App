export type DirectoryCategory = 'company' | 'factory' | 'market' | 'farm';

export interface DirectoryTypeItem {
  name: string;
  subtitle: string;
  iconKey: string;
}

export interface MarketSeedItem {
  id?: string;
  name: string;
  state: string;
  city: string;
  type: 'Major Market' | 'Regional Market' | 'Local Market' | 'Tech / Specialized Market' | 'Livestock / Agric Market';
  is_active?: boolean;
}

export const NIGERIA_STATES_ALL: string[] = [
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
  'FCT Abuja',
];

export const COMPANY_TYPES: DirectoryTypeItem[] = [
  { name: 'Rice Company', subtitle: 'Parboiled, local & packaged rice brands', iconKey: 'wheat' },
  { name: 'Sugar Company', subtitle: 'Refined sugar & bulk sweeteners', iconKey: 'package' },
  { name: 'Soap / Detergent Company', subtitle: 'Laundry soap, bars & washing powders', iconKey: 'sparkles' },
  { name: 'Cement Company', subtitle: 'Construction & masonry cement brands', iconKey: 'building' },
  { name: 'Flour Company', subtitle: 'Wheat flour, semovita & baking flour', iconKey: 'wheat' },
  { name: 'Oil & Gas Company', subtitle: 'Fuel, lubricants, LPG & energy', iconKey: 'fuel' },
  { name: 'Paint Company', subtitle: 'Emulsion, gloss & industrial coatings', iconKey: 'paintbrush' },
  { name: 'Plastics Company', subtitle: 'Household plastics, tanks & drums', iconKey: 'layers' },
  { name: 'Beverage / Water Company', subtitle: 'Bottled drinks, malt & table water', iconKey: 'cup' },
  { name: 'Dairy / Milk Company', subtitle: 'Milk powder, evaporated & dairy drinks', iconKey: 'milk' },
  { name: 'Pharmaceutical Company', subtitle: 'Approved medicines & healthcare supplies', iconKey: 'pill' },
  { name: 'Textile / Ankara Company', subtitle: 'Ankara, lace & quality fabrics', iconKey: 'shirt' },
  { name: 'Leather Company', subtitle: 'Processed hides, shoes & leather goods', iconKey: 'briefcase' },
  { name: 'Furniture Company', subtitle: 'Home, office & luxury woodwork', iconKey: 'sofa' },
  { name: 'Electronics Company', subtitle: 'TVs, fridges, inverters & appliances', iconKey: 'tv' },
  { name: 'Automobile / Spare Parts Company', subtitle: 'Vehicles, motorcycles & genuine parts', iconKey: 'car' },
  { name: 'Fertilizer Company', subtitle: 'NPK, urea & agricultural inputs', iconKey: 'sprout' },
  { name: 'Poultry Feed Company', subtitle: 'Starter, grower & layer feeds', iconKey: 'egg' },
  { name: 'Noodles / Pasta Company', subtitle: 'Instant noodles, spaghetti & macaroni', iconKey: 'utensils' },
  { name: 'Biscuit / Snack Company', subtitle: 'Biscuits, wafers & packaged snacks', iconKey: 'cookie' },
  { name: 'Cooking Oil Company', subtitle: 'Vegetable, soya & refined palm oils', iconKey: 'droplet' },
  { name: 'Tomato Paste Company', subtitle: 'Sachet & canned tomato mixes', iconKey: 'flame' },
  { name: 'Salt Company', subtitle: 'Iodized kitchen & industrial salts', iconKey: 'package' },
  { name: 'Battery Company', subtitle: 'Automotive, inverter & solar batteries', iconKey: 'battery' },
  { name: 'Solar / Renewable Energy Company', subtitle: 'Solar panels, lithium banks & kits', iconKey: 'sun' },
  { name: 'Steel & Building Materials Company', subtitle: 'Rods, roofing sheets & hardware', iconKey: 'hammer' },
  { name: 'Cosmetics / Personal Care Company', subtitle: 'Creams, lotions & hygiene lines', iconKey: 'sparkles' },
  { name: 'Telecom / Phone Distribution Company', subtitle: 'Smartphones, routers & accessories', iconKey: 'smartphone' },
];

export const FACTORY_TYPES: DirectoryTypeItem[] = [
  { name: 'Pure Water Factory', subtitle: 'Sachet & dispenser table water', iconKey: 'droplet' },
  { name: 'Bread / Bakery Factory', subtitle: 'Wholesale loaves, pastries & buns', iconKey: 'cookie' },
  { name: 'Sachet Water Factory', subtitle: 'NAFDAC-certified sachet water bags', iconKey: 'droplet' },
  { name: 'Bottled Water Factory', subtitle: '50cl, 75cl & 1.5L bottled packs', iconKey: 'cup' },
  { name: 'Block Industry', subtitle: 'Vibrating hollow & solid concrete blocks', iconKey: 'building' },
  { name: 'Ice Block Factory', subtitle: 'Commercial ice blocks & cold chain', iconKey: 'snowflake' },
  { name: 'Yogurt / Yoghurt Factory', subtitle: 'Sweetened, Greek & drinking yoghurt', iconKey: 'milk' },
  { name: 'Juice Factory', subtitle: 'Natural & packaged fruit drinks', iconKey: 'cup' },
  { name: 'Groundnut Oil Factory', subtitle: 'Locally pressed groundnut oil & cake', iconKey: 'droplet' },
  { name: 'Palm Oil Factory', subtitle: 'Refined & red palm oil mills', iconKey: 'flame' },
  { name: 'Rice Mill Factory', subtitle: 'Paddy de-stoning & rice milling', iconKey: 'wheat' },
  { name: 'Garri Processing Factory', subtitle: 'White & yellow cassava garri mills', iconKey: 'package' },
  { name: 'Soap Factory', subtitle: 'Liquid, bar & black soap production', iconKey: 'sparkles' },
  { name: 'Mattress Factory', subtitle: 'Orthopedic, foam & spring mattresses', iconKey: 'sofa' },
  { name: 'Plastic / Nylon Factory', subtitle: 'Polythene bags, buckets & bowls', iconKey: 'layers' },
  { name: 'Aluminum / Roofing Factory', subtitle: 'Long-span roofing & step tiles', iconKey: 'home' },
  { name: 'Furniture Factory', subtitle: 'Mass carpentry, doors & upholstery', iconKey: 'hammer' },
  { name: 'Animal Feed Mill Factory', subtitle: 'Fish & poultry pelletized feeds', iconKey: 'egg' },
  { name: 'Tissue & Paper Factory', subtitle: 'Toilet rolls, serviettes & towels', iconKey: 'layers' },
  { name: 'Maize / Corn Flour Mill Factory', subtitle: 'Maize flour, grits & corn meal', iconKey: 'wheat' },
  { name: 'Leather & Footwear Factory', subtitle: 'Sandals, boots & leather bags', iconKey: 'briefcase' },
  { name: 'Metal Fabrication & Welding Factory', subtitle: 'Gates, tanks & agro-machines', iconKey: 'wrench' },
];

export const FARM_TYPES: DirectoryTypeItem[] = [
  { name: 'Rice Farm', subtitle: 'Paddy rice & bulk grain harvests', iconKey: 'wheat' },
  { name: 'Maize Farm', subtitle: 'Yellow & white dry maize bags', iconKey: 'wheat' },
  { name: 'Poultry Farm', subtitle: 'Broilers, layers, crates of eggs', iconKey: 'egg' },
  { name: 'Fish Farm / Catfish', subtitle: 'Live, smoked & fingerling catfish', iconKey: 'fish' },
  { name: 'Cattle / Dairy Farm', subtitle: 'Beef cattle, bulls & fresh milk', iconKey: 'beef' },
  { name: 'Goat / Sheep Farm', subtitle: 'Rams, goats & livestock supply', iconKey: 'sprout' },
  { name: 'Vegetable Farm', subtitle: 'Fresh greens, cabbage, okra & lettuce', iconKey: 'sprout' },
  { name: 'Tomato Farm', subtitle: 'Baskets of fresh farm tomatoes', iconKey: 'flame' },
  { name: 'Pepper Farm', subtitle: 'Bell pepper, scotch bonnet & dried pepper', iconKey: 'flame' },
  { name: 'Yam Farm', subtitle: 'Wholesale tubers & Benue/Abuja yams', iconKey: 'package' },
  { name: 'Cassava Farm', subtitle: 'Raw cassava tubers & stems', iconKey: 'sprout' },
  { name: 'Groundnut Farm', subtitle: 'Shelled & unshelled groundnuts', iconKey: 'package' },
  { name: 'Soybeans Farm', subtitle: 'High-protein soybeans & oilseeds', iconKey: 'wheat' },
  { name: 'Snail Farm', subtitle: 'Giant African land snails', iconKey: 'sprout' },
  { name: 'Bee / Honey Farm', subtitle: 'Pure raw honey & beeswax', iconKey: 'sparkles' },
  { name: 'Onion Farm', subtitle: 'Red & white dry onion sacks', iconKey: 'package' },
  { name: 'Beans / Cowpea Farm', subtitle: 'Honey beans, iron beans & white beans', iconKey: 'wheat' },
  { name: 'Irish & Sweet Potato Farm', subtitle: 'Plateau Irish & sweet potatoes', iconKey: 'package' },
];

export const MARKET_SHOP_CATEGORIES: string[] = [
  'Phones & Accessories',
  'Clothes & Fashion',
  'Electronics & Power',
  'Foodstuffs & Provisions',
  'Vehicles & Spare Parts',
  'Appliances & Solar',
  'Beauty & Cosmetics',
  'General Merchandise',
];

export const BUSINESS_CATEGORY_LABELS: Record<DirectoryCategory, string> = {
  company: 'Company',
  factory: 'Factory',
  market: 'Market Shop',
  farm: 'Farm',
};

export function getBusinessTypesForCategory(category: DirectoryCategory): string[] {
  if (category === 'company') return COMPANY_TYPES.map((t) => t.name);
  if (category === 'factory') return FACTORY_TYPES.map((t) => t.name);
  if (category === 'farm') return FARM_TYPES.map((t) => t.name);
  return MARKET_SHOP_CATEGORIES;
}

const RAW_STATE_MARKETS: Record<string, Array<{ name: string; city: string; type?: MarketSeedItem['type'] }>> = {
  Abia: [
    { name: 'Ariaria International Market', city: 'Aba', type: 'Major Market' },
    { name: 'Ahia Ohuru (New Market)', city: 'Aba', type: 'Major Market' },
    { name: 'Cemetery Market Aba', city: 'Aba', type: 'Major Market' },
    { name: 'Ubani Ibeku Market', city: 'Umuahia', type: 'Major Market' },
    { name: 'Orie Ugba Market', city: 'Umuahia', type: 'Local Market' },
    { name: 'Ngwa Road Market', city: 'Aba', type: 'Local Market' },
    { name: 'Ndoki Road Market', city: 'Aba', type: 'Local Market' },
    { name: 'Ohafia Central Market', city: 'Ohafia', type: 'Local Market' },
  ],
  Adamawa: [
    { name: 'Jimeta Modern Market', city: 'Yola', type: 'Major Market' },
    { name: 'Yola Town Main Market', city: 'Yola', type: 'Major Market' },
    { name: 'Mubi International Market', city: 'Mubi', type: 'Major Market' },
    { name: 'Mubi Cattle Market', city: 'Mubi', type: 'Livestock / Agric Market' },
    { name: 'Numan Central Market', city: 'Numan', type: 'Regional Market' },
    { name: 'Gombi Central Market', city: 'Gombi', type: 'Local Market' },
    { name: 'Song Weekly Market', city: 'Song', type: 'Local Market' },
    { name: 'Mayo Belwa Market', city: 'Mayo Belwa', type: 'Local Market' },
  ],
  'Akwa Ibom': [
    { name: 'Itam International Market', city: 'Uyo', type: 'Major Market' },
    { name: 'Akpan Andem Market', city: 'Uyo', type: 'Major Market' },
    { name: 'Uyo Main Market', city: 'Uyo', type: 'Major Market' },
    { name: 'Eket Central Market', city: 'Eket', type: 'Regional Market' },
    { name: 'Ikot Ekpene Main Market', city: 'Ikot Ekpene', type: 'Regional Market' },
    { name: 'Oron Beach Market', city: 'Oron', type: 'Local Market' },
    { name: 'Etaha Itam Timber Market', city: 'Uyo', type: 'Tech / Specialized Market' },
  ],
  Anambra: [
    { name: 'Onitsha Main Market', city: 'Onitsha', type: 'Major Market' },
    { name: 'Nkwo Nnewi Market', city: 'Nnewi', type: 'Major Market' },
    { name: 'Ochanja Central Market', city: 'Onitsha', type: 'Major Market' },
    { name: 'Bridge Head Market', city: 'Onitsha', type: 'Major Market' },
    { name: 'Eke Awka Market', city: 'Awka', type: 'Regional Market' },
    { name: 'Relief Market Onitsha', city: 'Onitsha', type: 'Major Market' },
    { name: 'Ose Okwodu Market', city: 'Onitsha', type: 'Local Market' },
    { name: 'Building Materials International Market Ogidi', city: 'Ogidi', type: 'Tech / Specialized Market' },
  ],
  Bauchi: [
    { name: 'Wunti Market', city: 'Bauchi', type: 'Major Market' },
    { name: 'Muda Lawal Market', city: 'Bauchi', type: 'Major Market' },
    { name: 'Bauchi Central Market', city: 'Bauchi', type: 'Major Market' },
    { name: 'Azare Central Market', city: 'Azare', type: 'Regional Market' },
    { name: 'Misau Central Market', city: 'Misau', type: 'Local Market' },
    { name: 'Gombe Gate Market', city: 'Bauchi', type: 'Local Market' },
    { name: 'Alkaleri Market', city: 'Alkaleri', type: 'Livestock / Agric Market' },
  ],
  Bayelsa: [
    { name: 'Swali Ultra-Modern Market', city: 'Yenagoa', type: 'Major Market' },
    { name: 'Kpansia Market', city: 'Yenagoa', type: 'Major Market' },
    { name: 'Tombia Market', city: 'Yenagoa', type: 'Regional Market' },
    { name: 'Opolo Market', city: 'Yenagoa', type: 'Local Market' },
    { name: 'Akenfa Market', city: 'Yenagoa', type: 'Local Market' },
    { name: 'Sagbama Town Market', city: 'Sagbama', type: 'Local Market' },
    { name: 'Ogbia Waterside Market', city: 'Ogbia', type: 'Local Market' },
  ],
  Benue: [
    { name: 'Wurukum Market', city: 'Makurdi', type: 'Major Market' },
    { name: 'Makurdi Modern Market', city: 'Makurdi', type: 'Major Market' },
    { name: 'North Bank Market', city: 'Makurdi', type: 'Regional Market' },
    { name: 'Gboko Main Market', city: 'Gboko', type: 'Major Market' },
    { name: 'Otukpo Main Market', city: 'Otukpo', type: 'Regional Market' },
    { name: 'Zaki Biam International Yam Market', city: 'Zaki Biam', type: 'Livestock / Agric Market' },
    { name: 'High Level Market', city: 'Makurdi', type: 'Local Market' },
  ],
  Borno: [
    { name: 'Monday Market Maiduguri', city: 'Maiduguri', type: 'Major Market' },
    { name: 'Gamboru Market', city: 'Maiduguri', type: 'Major Market' },
    { name: 'Baga Road Fish Market', city: 'Maiduguri', type: 'Livestock / Agric Market' },
    { name: 'Custom Area Market', city: 'Maiduguri', type: 'Regional Market' },
    { name: 'Tashan Kano Market', city: 'Maiduguri', type: 'Local Market' },
    { name: 'Biu Central Market', city: 'Biu', type: 'Regional Market' },
    { name: 'Maiduguri Livestock Market', city: 'Maiduguri', type: 'Livestock / Agric Market' },
  ],
  'Cross River': [
    { name: 'Watt Market Calabar', city: 'Calabar', type: 'Major Market' },
    { name: 'Marian Market Calabar', city: 'Calabar', type: 'Major Market' },
    { name: 'Mbukpa Market', city: 'Calabar', type: 'Local Market' },
    { name: '8 Miles Market', city: 'Calabar', type: 'Regional Market' },
    { name: 'Ikom Main Market', city: 'Ikom', type: 'Regional Market' },
    { name: 'Ogoja Igoli Market', city: 'Ogoja', type: 'Local Market' },
    { name: 'Bogobiri Craft Market', city: 'Calabar', type: 'Tech / Specialized Market' },
  ],
  Delta: [
    { name: 'Ogbeogonogo Market', city: 'Asaba', type: 'Major Market' },
    { name: 'Igbudu Market', city: 'Warri', type: 'Major Market' },
    { name: 'Effurun Market', city: 'Effurun', type: 'Major Market' },
    { name: 'Main Market Warri', city: 'Warri', type: 'Major Market' },
    { name: 'Ogbegonogo Fish & Food Market', city: 'Asaba', type: 'Livestock / Agric Market' },
    { name: 'Ughelli Main Market', city: 'Ughelli', type: 'Regional Market' },
    { name: 'Sapele Central Market', city: 'Sapele', type: 'Regional Market' },
    { name: 'Agbor Main Market', city: 'Agbor', type: 'Local Market' },
  ],
  Ebonyi: [
    { name: 'Margaret Umahi International Market', city: 'Abakaliki', type: 'Major Market' },
    { name: 'Abakpa Main Market', city: 'Abakaliki', type: 'Major Market' },
    { name: 'Kpirikpiri Market', city: 'Abakaliki', type: 'Local Market' },
    { name: 'Afikpo Eke Market', city: 'Afikpo', type: 'Regional Market' },
    { name: 'Onueke Main Market', city: 'Onueke', type: 'Local Market' },
    { name: 'Abakaliki Rice Mill Market', city: 'Abakaliki', type: 'Livestock / Agric Market' },
  ],
  Edo: [
    { name: 'Oba Market Benin', city: 'Benin City', type: 'Major Market' },
    { name: 'New Benin Market', city: 'Benin City', type: 'Major Market' },
    { name: 'Uselu Market', city: 'Benin City', type: 'Major Market' },
    { name: 'Santana Market', city: 'Benin City', type: 'Regional Market' },
    { name: 'Ekioba Market', city: 'Benin City', type: 'Local Market' },
    { name: 'Ekpoma Main Market', city: 'Ekpoma', type: 'Regional Market' },
    { name: 'Auchi Central Market', city: 'Auchi', type: 'Regional Market' },
  ],
  Ekiti: [
    { name: 'Oja Oba (King’s Market) Ado Ekiti', city: 'Ado Ekiti', type: 'Major Market' },
    { name: 'Bisi Egbeyemi Market', city: 'Ado Ekiti', type: 'Major Market' },
    { name: 'Fayose Market', city: 'Ado Ekiti', type: 'Regional Market' },
    { name: 'Awedele Market', city: 'Ado Ekiti', type: 'Local Market' },
    { name: 'Ikole Central Market', city: 'Ikole Ekiti', type: 'Regional Market' },
    { name: 'Ikere Ekiti Main Market', city: 'Ikere Ekiti', type: 'Local Market' },
  ],
  Enugu: [
    { name: 'Ogbete Main Market', city: 'Enugu', type: 'Major Market' },
    { name: 'Kenyatta Market', city: 'Enugu', type: 'Major Market' },
    { name: 'New Market Enugu', city: 'Enugu', type: 'Major Market' },
    { name: 'Artisan Market', city: 'Enugu', type: 'Regional Market' },
    { name: 'Abakpa Nike Market', city: 'Enugu', type: 'Local Market' },
    { name: 'Orie Orba Market', city: 'Nsukka', type: 'Regional Market' },
    { name: 'Ogige Market Nsukka', city: 'Nsukka', type: 'Major Market' },
  ],
  Gombe: [
    { name: 'Gombe Main Market', city: 'Gombe', type: 'Major Market' },
    { name: 'Tudun Hatsi Market', city: 'Gombe', type: 'Livestock / Agric Market' },
    { name: 'Baban Kasuwa Gombe', city: 'Gombe', type: 'Major Market' },
    { name: 'Tashan Dukku Market', city: 'Gombe', type: 'Local Market' },
    { name: 'Kaltungo Market', city: 'Kaltungo', type: 'Regional Market' },
    { name: 'Billiri Central Market', city: 'Billiri', type: 'Local Market' },
    { name: 'Bajoga Main Market', city: 'Bajoga', type: 'Local Market' },
  ],
  Imo: [
    { name: 'Eke Ukwu Owerri Market', city: 'Owerri', type: 'Major Market' },
    { name: 'Relief Market Owerri', city: 'Owerri', type: 'Major Market' },
    { name: 'Alaba International Market Naze', city: 'Owerri', type: 'Tech / Specialized Market' },
    { name: 'Orlu International Market', city: 'Orlu', type: 'Major Market' },
    { name: 'Okigwe Central Market', city: 'Okigwe', type: 'Regional Market' },
    { name: 'Orie Uratta Market', city: 'Owerri', type: 'Local Market' },
  ],
  Jigawa: [
    { name: 'Dutse Ultra-Modern Market', city: 'Dutse', type: 'Major Market' },
    { name: 'Hadejia Central Market', city: 'Hadejia', type: 'Major Market' },
    { name: 'Gumel International Market', city: 'Gumel', type: 'Regional Market' },
    { name: 'Maigatari Border Market', city: 'Maigatari', type: 'Livestock / Agric Market' },
    { name: 'Kazaure Central Market', city: 'Kazaure', type: 'Regional Market' },
    { name: 'Sara Market', city: 'Gwaram', type: 'Local Market' },
    { name: 'Ringim Main Market', city: 'Ringim', type: 'Local Market' },
  ],
  Kaduna: [
    { name: 'Central Market Kaduna (Sheikh Abubakar Gumi)', city: 'Kaduna', type: 'Major Market' },
    { name: 'Kawo Market', city: 'Kaduna', type: 'Major Market' },
    { name: 'Sabon Gari Market Zaria', city: 'Zaria', type: 'Major Market' },
    { name: 'Tudun Wada Market Zaria', city: 'Zaria', type: 'Regional Market' },
    { name: 'KC Kofar Kwarbai', city: 'Zaria', type: 'Local Market' },
    { name: 'Kasuwar Bacci Market', city: 'Kaduna', type: 'Major Market' },
    { name: 'Panteka Market', city: 'Kaduna', type: 'Tech / Specialized Market' },
    { name: 'Station Market Kaduna', city: 'Kaduna', type: 'Local Market' },
    { name: 'Kafanchan Central Market', city: 'Kafanchan', type: 'Regional Market' },
  ],
  Kano: [
    { name: 'Sabon Gari Market', city: 'Kano', type: 'Major Market' },
    { name: 'Kantin Kwari Textile Market', city: 'Kano', type: 'Major Market' },
    { name: 'Kurmi Market', city: 'Kano', type: 'Major Market' },
    { name: 'Singer Market', city: 'Kano', type: 'Major Market' },
    { name: 'Dawanau International Grain Market', city: 'Kano', type: 'Livestock / Agric Market' },
    { name: 'Kofar Wambai Market', city: 'Kano', type: 'Major Market' },
    { name: 'Abubakar Rimi Market', city: 'Kano', type: 'Major Market' },
    { name: 'Yan Kaba Market', city: 'Kano', type: 'Livestock / Agric Market' },
    { name: 'Yan Lemo Fruit Market', city: 'Kano', type: 'Livestock / Agric Market' },
    { name: 'Farm Centre Phone Market', city: 'Kano', type: 'Tech / Specialized Market' },
  ],
  Katsina: [
    { name: 'Katsina Central Market', city: 'Katsina', type: 'Major Market' },
    { name: 'Charke Market', city: 'Katsina', type: 'Regional Market' },
    { name: 'Funtua Central Market', city: 'Funtua', type: 'Major Market' },
    { name: 'Daura Central Market', city: 'Daura', type: 'Major Market' },
    { name: 'Malumfashi Main Market', city: 'Malumfashi', type: 'Regional Market' },
    { name: 'Mai’adua International Market', city: 'Mai’adua', type: 'Livestock / Agric Market' },
    { name: 'Kofar Kaura Market', city: 'Katsina', type: 'Local Market' },
  ],
  Kebbi: [
    { name: 'Birnin Kebbi Central Market', city: 'Birnin Kebbi', type: 'Major Market' },
    { name: 'Argungu Central Market', city: 'Argungu', type: 'Regional Market' },
    { name: 'Yauri Main Market', city: 'Yauri', type: 'Regional Market' },
    { name: 'Zuru Central Market', city: 'Zuru', type: 'Regional Market' },
    { name: 'Jega Main Market', city: 'Jega', type: 'Major Market' },
    { name: 'Kamba Border Market', city: 'Kamba', type: 'Livestock / Agric Market' },
  ],
  Kogi: [
    { name: 'Lokoja International Market', city: 'Lokoja', type: 'Major Market' },
    { name: 'Old Market Lokoja', city: 'Lokoja', type: 'Local Market' },
    { name: 'Okene Central Market', city: 'Okene', type: 'Major Market' },
    { name: 'Anyigba Main Market', city: 'Anyigba', type: 'Regional Market' },
    { name: 'Kabba Central Market', city: 'Kabba', type: 'Regional Market' },
    { name: 'Idah Main Market', city: 'Idah', type: 'Local Market' },
  ],
  Kwara: [
    { name: 'Oja Oba Market Ilorin', city: 'Ilorin', type: 'Major Market' },
    { name: 'Mandate Market', city: 'Ilorin', type: 'Major Market' },
    { name: 'Ipata Market', city: 'Ilorin', type: 'Major Market' },
    { name: 'Baboko Market', city: 'Ilorin', type: 'Regional Market' },
    { name: 'Oja Tuntun Market', city: 'Ilorin', type: 'Local Market' },
    { name: 'Offa Owode Market', city: 'Offa', type: 'Regional Market' },
  ],
  Lagos: [
    { name: 'Balogun Market', city: 'Lagos Island', type: 'Major Market' },
    { name: 'Computer Village Ikeja', city: 'Ikeja', type: 'Tech / Specialized Market' },
    { name: 'Alaba International Market', city: 'Ojo', type: 'Major Market' },
    { name: 'Mile 12 International Market', city: 'Ketu', type: 'Livestock / Agric Market' },
    { name: 'Oshodi Market', city: 'Oshodi', type: 'Major Market' },
    { name: 'Trade Fair Complex (ASPAMDA)', city: 'Ojo', type: 'Major Market' },
    { name: 'Idumota Market', city: 'Lagos Island', type: 'Major Market' },
    { name: 'Ladipo Auto Spare Parts Market', city: 'Mushin', type: 'Tech / Specialized Market' },
    { name: 'Yaba Tejuosho Market', city: 'Yaba', type: 'Major Market' },
    { name: 'Daleko Rice & Grain Market', city: 'Mushin', type: 'Livestock / Agric Market' },
  ],
  Nasarawa: [
    { name: 'Lafia Modern Market', city: 'Lafia', type: 'Major Market' },
    { name: 'Keffi Central Market', city: 'Keffi', type: 'Major Market' },
    { name: 'Mararaba Building & Food Market', city: 'Mararaba', type: 'Major Market' },
    { name: 'Masaka Central Market', city: 'Masaka', type: 'Regional Market' },
    { name: 'Akwanga Main Market', city: 'Akwanga', type: 'Regional Market' },
    { name: 'Nasarawa Eggon Market', city: 'Nasarawa Eggon', type: 'Local Market' },
  ],
  Niger: [
    { name: 'Kure Ultra-Modern Market Minna', city: 'Minna', type: 'Major Market' },
    { name: 'Gwari Market Minna', city: 'Minna', type: 'Major Market' },
    { name: 'Suleja Central Market', city: 'Suleja', type: 'Major Market' },
    { name: 'Madalla Market', city: 'Suleja', type: 'Regional Market' },
    { name: 'Bida Old Market', city: 'Bida', type: 'Regional Market' },
    { name: 'Kontagora Central Market', city: 'Kontagora', type: 'Regional Market' },
    { name: 'Bussa Market', city: 'New Bussa', type: 'Local Market' },
  ],
  Ogun: [
    { name: 'Kuto Market Abeokuta', city: 'Abeokuta', type: 'Major Market' },
    { name: 'Lafenwa Market', city: 'Abeokuta', type: 'Major Market' },
    { name: 'Itoku Adire Textile Market', city: 'Abeokuta', type: 'Tech / Specialized Market' },
    { name: 'Sango Ota Market', city: 'Ota', type: 'Major Market' },
    { name: 'Kara Cattle Market Berger', city: 'Isheri', type: 'Livestock / Agric Market' },
    { name: 'Sagamu Sabo Market', city: 'Sagamu', type: 'Regional Market' },
    { name: 'Ijebu Ode Ita Osu Market', city: 'Ijebu Ode', type: 'Regional Market' },
  ],
  Ondo: [
    { name: 'Oja Oba (King’s Market) Akure', city: 'Akure', type: 'Major Market' },
    { name: 'Isikan Market', city: 'Akure', type: 'Major Market' },
    { name: 'Shasha Market Akure', city: 'Akure', type: 'Livestock / Agric Market' },
    { name: 'Ondo Town Main Market', city: 'Ondo', type: 'Regional Market' },
    { name: 'Owo Oja Oba Market', city: 'Owo', type: 'Regional Market' },
    { name: 'Ore Central Market', city: 'Ore', type: 'Local Market' },
  ],
  Osun: [
    { name: 'Oja Oba Market Osogbo', city: 'Osogbo', type: 'Major Market' },
    { name: 'Ayegbaju International Market', city: 'Osogbo', type: 'Major Market' },
    { name: 'Igbona Market', city: 'Osogbo', type: 'Regional Market' },
    { name: 'Sabo Market Ile-Ife', city: 'Ile-Ife', type: 'Regional Market' },
    { name: 'Atakumosa Market Ilesa', city: 'Ilesa', type: 'Major Market' },
    { name: 'Ede Timi Market', city: 'Ede', type: 'Local Market' },
  ],
  Oyo: [
    { name: 'Bodija Market', city: 'Ibadan', type: 'Major Market' },
    { name: 'Dugbe Market', city: 'Ibadan', type: 'Major Market' },
    { name: 'Gbagi International Market', city: 'Ibadan', type: 'Major Market' },
    { name: 'Oja Oba Ibadan', city: 'Ibadan', type: 'Major Market' },
    { name: 'Aleshinloye Market', city: 'Ibadan', type: 'Regional Market' },
    { name: 'Sasa Tomato & Pepper Market', city: 'Ibadan', type: 'Livestock / Agric Market' },
    { name: 'Oyo Town Akesan Market', city: 'Oyo', type: 'Regional Market' },
    { name: 'Ogbomoso Sabo Market', city: 'Ogbomoso', type: 'Regional Market' },
  ],
  Plateau: [
    { name: 'Terminus Market', city: 'Jos', type: 'Major Market' },
    { name: 'Jos Main Market', city: 'Jos', type: 'Major Market' },
    { name: 'Bukuru Central Market', city: 'Jos South', type: 'Major Market' },
    { name: 'Katako Market', city: 'Jos', type: 'Major Market' },
    { name: 'Farin Gada Tomato Market', city: 'Jos', type: 'Livestock / Agric Market' },
    { name: 'Building Materials Market Jos', city: 'Jos South', type: 'Tech / Specialized Market' },
    { name: 'Rukuba Road Market', city: 'Jos', type: 'Local Market' },
    { name: 'Pankshin Main Market', city: 'Pankshin', type: 'Regional Market' },
  ],
  Rivers: [
    { name: 'Mile 1 Market', city: 'Port Harcourt', type: 'Major Market' },
    { name: 'Mile 3 Market', city: 'Port Harcourt', type: 'Major Market' },
    { name: 'Oil Mill Market', city: 'Port Harcourt', type: 'Major Market' },
    { name: 'Creek Road Market', city: 'Port Harcourt', type: 'Major Market' },
    { name: 'Rumuokoro Market', city: 'Port Harcourt', type: 'Regional Market' },
    { name: 'New Layout Market', city: 'Port Harcourt', type: 'Local Market' },
    { name: 'Bonny Town Main Market', city: 'Bonny', type: 'Local Market' },
  ],
  Sokoto: [
    { name: 'Sokoto Central Market', city: 'Sokoto', type: 'Major Market' },
    { name: 'Kara Market Sokoto', city: 'Sokoto', type: 'Livestock / Agric Market' },
    { name: 'Old Market Sokoto', city: 'Sokoto', type: 'Local Market' },
    { name: 'Illela Border Market', city: 'Illela', type: 'Livestock / Agric Market' },
    { name: 'Tambuwal Central Market', city: 'Tambuwal', type: 'Regional Market' },
    { name: 'Wamakko Market', city: 'Wamakko', type: 'Local Market' },
  ],
  Taraba: [
    { name: 'Jalingo Main Market', city: 'Jalingo', type: 'Major Market' },
    { name: 'Kasuwan Bera Market', city: 'Jalingo', type: 'Local Market' },
    { name: 'Wukari Yam & Food Market', city: 'Wukari', type: 'Livestock / Agric Market' },
    { name: 'Takum Central Market', city: 'Takum', type: 'Regional Market' },
    { name: 'Iware Livestock Market', city: 'Ardo Kola', type: 'Livestock / Agric Market' },
    { name: 'Bali Main Market', city: 'Bali', type: 'Local Market' },
  ],
  Yobe: [
    { name: 'Damaturu Sunday Market', city: 'Damaturu', type: 'Major Market' },
    { name: 'Potiskum Central Market', city: 'Potiskum', type: 'Major Market' },
    { name: 'Potiskum Cattle Market', city: 'Potiskum', type: 'Livestock / Agric Market' },
    { name: 'Gashua Central Market', city: 'Gashua', type: 'Regional Market' },
    { name: 'Nguru Main Market', city: 'Nguru', type: 'Regional Market' },
    { name: 'Geidam Market', city: 'Geidam', type: 'Local Market' },
  ],
  Zamfara: [
    { name: 'Lafiya Gusau Market', city: 'Gusau', type: 'Major Market' },
    { name: 'Gusau Central Market', city: 'Gusau', type: 'Major Market' },
    { name: 'Tudun Wada Gusau Market', city: 'Gusau', type: 'Regional Market' },
    { name: 'Kaura Namoda Market', city: 'Kaura Namoda', type: 'Major Market' },
    { name: 'Talata Mafara Market', city: 'Talata Mafara', type: 'Regional Market' },
    { name: 'Tsafe Main Market', city: 'Tsafe', type: 'Local Market' },
    { name: 'Anka Livestock Market', city: 'Anka', type: 'Livestock / Agric Market' },
  ],
  'FCT Abuja': [
    { name: 'Wuse Market', city: 'Wuse', type: 'Major Market' },
    { name: 'Garki International Market', city: 'Garki', type: 'Major Market' },
    { name: 'Utako Market', city: 'Utako', type: 'Major Market' },
    { name: 'Nyanya Market', city: 'Nyanya', type: 'Major Market' },
    { name: 'Kado Fish & Food Market', city: 'Kado', type: 'Livestock / Agric Market' },
    { name: 'Kubwa Village Market', city: 'Kubwa', type: 'Regional Market' },
    { name: 'Dei-Dei Building Materials Market', city: 'Dei-Dei', type: 'Tech / Specialized Market' },
    { name: 'Zuba Fruit & Grain Market', city: 'Zuba', type: 'Livestock / Agric Market' },
    { name: 'Gwagwalada Central Market', city: 'Gwagwalada', type: 'Regional Market' },
    { name: 'Karu Market', city: 'Karu', type: 'Local Market' },
  ],
};

export const NIGERIA_MARKETS_CATALOG: MarketSeedItem[] = Object.entries(RAW_STATE_MARKETS).flatMap(
  ([state, list]) =>
    list.map((m) => ({
      name: m.name,
      state,
      city: m.city,
      type: m.type || 'Major Market',
      is_active: true,
    }))
);

export function getMarketsForStateCatalog(state: string): MarketSeedItem[] {
  const clean = (state || '').trim().toLowerCase();
  return NIGERIA_MARKETS_CATALOG.filter((m) => m.state.toLowerCase() === clean);
}

/**
 * Infers structured (state, city, market_name) from legacy public.shops rows such as:
 * - MARGOR TRADER ("KC kofs kwarbai" -> Zaria, Kaduna)
 * - GOLA SHOP TRADING ("Lafiya gusau" -> Gusau, Zamfara)
 */
export function inferLegacyShopDirectoryMeta(shop: {
  id?: string;
  name?: string;
  market?: string;
  address?: string;
  description?: string;
}): {
  business_category: DirectoryCategory;
  business_type: string;
  state: string;
  city: string;
  market_name: string;
} {
  const nameUpper = String(shop.name || '').toUpperCase();
  const marketRaw = String(shop.market || shop.address || '').trim();
  const marketLower = marketRaw.toLowerCase();

  if (nameUpper.includes('MARGOR') || marketLower.includes('kwarbai') || marketLower.includes('kofar')) {
    return {
      business_category: 'market',
      business_type: shop.description || 'Phones & Accessories',
      state: 'Kaduna',
      city: 'Zaria',
      market_name: 'KC Kofar Kwarbai',
    };
  }

  if (nameUpper.includes('GOLA') || marketLower.includes('lafiya') || marketLower.includes('gusau')) {
    return {
      business_category: 'market',
      business_type: shop.description || 'Phones & Accessories',
      state: 'Zamfara',
      city: 'Gusau',
      market_name: 'Lafiya Gusau Market',
    };
  }

  // Match against known catalog markets or states
  const catalogMatch = NIGERIA_MARKETS_CATALOG.find(
    (m) =>
      marketLower.includes(m.name.toLowerCase()) ||
      m.name.toLowerCase().includes(marketLower)
  );
  if (catalogMatch) {
    return {
      business_category: 'market',
      business_type: shop.description || 'General Merchandise',
      state: catalogMatch.state,
      city: catalogMatch.city,
      market_name: catalogMatch.name,
    };
  }

  const stateMatch = NIGERIA_STATES_ALL.find((st) =>
    marketLower.includes(st.toLowerCase().replace('fct ', ''))
  );

  return {
    business_category: 'market',
    business_type: shop.description || 'General Merchandise',
    state: stateMatch || 'FCT Abuja',
    city: marketRaw || stateMatch || 'Abuja',
    market_name: marketRaw || 'Wuse Market',
  };
}
