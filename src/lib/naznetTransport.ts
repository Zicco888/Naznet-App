import { pbDb as supabase } from './pocketbaseClient';
import {
  insertWalletTransactionAtomic,
  readShopAvailableFromRow,
  updateShopRowSchemaAdaptive,
} from './shopWallet';
import {
  extractMissingOrderColumnName,
  isValidUuid,
  safeAmount,
  safeQuantity,
} from './ordersEscrow';
import { deductStockForCompletedSale, SaleStockLineItem } from './shopInventory';
import { qualifyReferralAfterSaleInSupabase } from './referralSettings';

export type DeliveryStage =
  | 'pending_payment'
  | 'paid_escrow'
  | 'seller_preparing'
  | 'ready_for_pickup'
  | 'rider_picked_up'
  | 'on_the_way'
  | 'delivered'
  | 'completed'
  | 'disputed';

export type DistanceTier = 'same_city' | 'same_state' | 'neighbor_state' | 'far_state';

export interface DeliveryAddressDetails {
  state: string;
  lga: string;
  areaStreet: string;
  houseNumber: string;
  phone: string;
  landmark: string;
  fullFormatted: string;
}

export interface DeliveryRiderInfo {
  name: string;
  phone: string;
  trackingCode: string;
  assignedAt: string;
}

export interface DeliveryTimelineEntry {
  stage: DeliveryStage;
  label: string;
  timestamp: string;
  note: string;
}

export interface DeliveryEscrowSplit {
  productAmount: number;
  deliveryFee: number;
  deliveryRecipient: 'seller_arranged' | 'transport_wallet';
  releasedAt: string;
  autoConfirmed?: boolean;
}

export interface OrderTransportMetadata {
  delivery_option: 'delivery' | 'pickup';
  delivery_status: DeliveryStage;
  product_subtotal: number;
  delivery_fee: number;
  base_fee: number;
  weight_fee: number;
  total_weight_kg: number;
  distance_tier: DistanceTier;
  origin_city: string;
  origin_state: string;
  dest_city: string;
  dest_state: string;
  route_label: string; // e.g. "Jos to Jos"
  fee_breakdown: string; // e.g. "Delivery: ₦1,500 (Jos to Jos)"
  address: DeliveryAddressDetails;
  rider?: DeliveryRiderInfo | null;
  timeline: DeliveryTimelineEntry[];
  paid_at?: string | null;
  delivered_at?: string | null;
  auto_confirm_at?: string | null;
  completed_at?: string | null;
  escrow_split?: DeliveryEscrowSplit | null;
  dispute_reason?: string | null;
  disputed_at?: string | null;
}

export const DELIVERY_STAGE_FLOW: Array<{
  stage: DeliveryStage;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    stage: 'pending_payment',
    label: 'Pending Payment',
    shortLabel: 'Pending',
    description: 'Order created and awaiting escrow funding',
  },
  {
    stage: 'paid_escrow',
    label: 'Paid (Escrow)',
    shortLabel: 'Paid Escrow',
    description: 'Product + Delivery fee secured in Naznet Escrow',
  },
  {
    stage: 'seller_preparing',
    label: 'Seller Preparing',
    shortLabel: 'Preparing',
    description: 'Seller is packing and verifying your items',
  },
  {
    stage: 'ready_for_pickup',
    label: 'Ready for Pickup',
    shortLabel: 'Ready',
    description: 'Package sealed and waiting for dispatch rider',
  },
  {
    stage: 'rider_picked_up',
    label: 'Rider Picked Up',
    shortLabel: 'Picked Up',
    description: 'Dispatch rider has collected your parcel',
  },
  {
    stage: 'on_the_way',
    label: 'On The Way',
    shortLabel: 'On The Way',
    description: 'Rider is en route to your delivery address',
  },
  {
    stage: 'delivered',
    label: 'Delivered',
    shortLabel: 'Delivered',
    description: 'Order delivered — confirm receipt within 24 hours',
  },
  {
    stage: 'completed',
    label: 'Completed (Escrow Released)',
    shortLabel: 'Completed',
    description: 'Buyer confirmed receipt — Escrow split & released',
  },
];

export const STAGE_INDEX_MAP: Record<DeliveryStage, number> = {
  pending_payment: 0,
  paid_escrow: 1,
  seller_preparing: 2,
  ready_for_pickup: 3,
  rider_picked_up: 4,
  on_the_way: 5,
  delivered: 6,
  completed: 7,
  disputed: -1,
};

export function getDeliveryStageLabel(stage?: DeliveryStage | string | null): string {
  if (!stage) return 'Paid (Escrow)';
  if (stage === 'disputed') return 'Disputed (Kaya bai yi ba)';
  const found = DELIVERY_STAGE_FLOW.find((s) => s.stage === stage);
  return found ? found.label : 'Paid (Escrow)';
}

export function getDeliveryStageBadgeClass(stage?: DeliveryStage | string | null): string {
  switch (stage) {
    case 'completed':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    case 'delivered':
      return 'bg-teal-500/20 text-teal-300 border-teal-500/40';
    case 'on_the_way':
    case 'rider_picked_up':
      return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
    case 'ready_for_pickup':
    case 'seller_preparing':
      return 'bg-purple-500/20 text-purple-200 border-purple-400/40';
    case 'disputed':
      return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
    default:
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
}

export function getDeliveryStageLightBadgeClass(stage?: DeliveryStage | string | null): string {
  switch (stage) {
    case 'completed':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'delivered':
      return 'bg-teal-100 text-teal-800 border-teal-200';
    case 'on_the_way':
    case 'rider_picked_up':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'ready_for_pickup':
    case 'seller_preparing':
      return 'bg-purple-100 text-purple-800 border-purple-200';
    case 'disputed':
      return 'bg-rose-100 text-rose-700 border-rose-200';
    default:
      return 'bg-amber-100 text-amber-800 border-amber-200';
  }
}

/**
 * All 36 Nigerian States + FCT Abuja (canonical names)
 */
export const NIGERIA_ALL_STATES: string[] = [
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
];

/**
 * Primary LGAs / Cities per Nigerian State for dropdown selection
 */
export const NIGERIA_STATE_LGAS: Record<string, string[]> = {
  Abia: ['Aba North', 'Aba South', 'Umuahia North', 'Umuahia South', 'Ohafia', 'Osisioma Ngwa'],
  Adamawa: ['Yola North', 'Yola South', 'Mubi North', 'Mubi South', 'Numan', 'Girei'],
  'Akwa Ibom': ['Uyo', 'Eket', 'Ikot Ekpene', 'Oron', 'Ibeno', 'Abak'],
  Anambra: ['Onitsha North', 'Onitsha South', 'Awka South', 'Nnewi North', 'Idemili North', 'Aguata'],
  Bauchi: ['Bauchi', 'Azare (Katagum)', 'Misau', 'Ningi', 'Toro', 'Tafawa Balewa'],
  Bayelsa: ['Yenagoa', 'Ogbia', 'Sagbama', 'Brass', 'Southern Ijaw'],
  Benue: ['Makurdi', 'Gboko', 'Otukpo', 'Katsina-Ala', 'Vandeikya'],
  Borno: ['Maiduguri', 'Jere', 'Biu', 'Bama', 'Konduga'],
  'Cross River': ['Calabar Municipal', 'Calabar South', 'Ikom', 'Ogoja', 'Obudu'],
  Delta: ['Warri South', 'Asaba (Oshimili South)', 'Ughelli North', 'Sapele', 'Uvwie'],
  Ebonyi: ['Abakaliki', 'Afikpo North', 'Ezza North', 'Onicha', 'Ikwo'],
  Edo: ['Oredo (Benin City)', 'Egor', 'Ikpoba-Okha', 'Esan West (Ekpoma)', 'Etsako West (Auchi)'],
  Ekiti: ['Ado-Ekiti', 'Ikole', 'Ijero', 'Ikere', 'Oye'],
  Enugu: ['Enugu North', 'Enugu South', 'Enugu East', 'Nsukka', 'Udi', 'Awgu'],
  'FCT Abuja': ['Abuja Municipal (AMAC)', 'Bwari', 'Gwagwalada', 'Kuje', 'Kwali', 'Abaji'],
  Gombe: ['Gombe', 'Akko', 'Billiri', 'Kaltungo', 'Dukku'],
  Imo: ['Owerri Municipal', 'Owerri North', 'Owerri West', 'Orlu', 'Okigwe'],
  Jigawa: ['Dutse', 'Hadejia', 'Gumel', 'Kazaure', 'Ringim'],
  Kaduna: ['Kaduna North', 'Kaduna South', 'Zaria', 'Chikun', 'Igabi', 'Kafanchan (Jema’a)'],
  Kano: ['Kano Municipal', 'Nassarawa', 'Fagge', 'Dala', 'Tarauni', 'Gwale', 'Ungogo', 'Kumbotso'],
  Katsina: ['Katsina', 'Funtua', 'Daura', 'Malumfashi', 'Dutsin-Ma'],
  Kebbi: ['Birnin Kebbi', 'Argungu', 'Yauri', 'Zuru', 'Jega'],
  Kogi: ['Lokoja', 'Okene', 'Idah', 'Kabba/Bunu', 'Ankpa', 'Dekina'],
  Kwara: ['Ilorin West', 'Ilorin East', 'Ilorin South', 'Offa', 'Omu-Aran'],
  Lagos: ['Ikeja', 'Lagos Island', 'Eti-Osa (Lekki/VI)', 'Surulere', 'Alimosho', 'Ojo (Alaba)', 'Kosofe', 'Yaba / Mainland', 'Ikorodu', 'Badagry'],
  Nasarawa: ['Lafia', 'Karu', 'Keffi', 'Akwanga', 'Nasarawa', 'Doma'],
  Niger: ['Minna (Chanchaga)', 'Suleja', 'Bida', 'Kontagora', 'Bosso', 'Lapai'],
  Ogun: ['Abeokuta South', 'Abeokuta North', 'Ado-Odo/Ota', 'Sagamu', 'Ijebu Ode', 'Obafemi Owode'],
  Ondo: ['Akure South', 'Akure North', 'Ondo West', 'Owo', 'Okitipupa'],
  Osun: ['Osogbo', 'Ife Central', 'Ilesa East', 'Ede North', 'Iwo'],
  Oyo: ['Ibadan North', 'Ibadan South-West', 'Ibadan North-East', 'Ogbomosho North', 'Oyo East'],
  Plateau: ['Jos North', 'Jos South', 'Jos East', 'Barkin Ladi', 'Bokkos', 'Bassa', 'Mangu', 'Pankshin', 'Shendam', 'Langtang North'],
  Rivers: ['Port Harcourt', 'Obio-Akpor', 'Eleme', 'Ikwerre', 'Oyigbo', 'Bonny'],
  Sokoto: ['Sokoto North', 'Sokoto South', 'Wamako', 'Tambuwal', 'Gwadabawa'],
  Taraba: ['Jalingo', 'Wukari', 'Takum', 'Bali', 'Sardauna'],
  Yobe: ['Damaturu', 'Potiskum', 'Gashua (Bade)', 'Nguru', 'Geidam'],
  Zamfara: ['Gusau', 'Kaura Namoda', 'Talata Mafara', 'Anka', 'Bungudu'],
};

/**
 * Geographic State Adjacency Map for Nigeria (real neighboring states)
 */
const NIGERIA_NEIGHBOR_STATES: Record<string, string[]> = {
  Abia: ['Imo', 'Anambra', 'Enugu', 'Ebonyi', 'Cross River', 'Akwa Ibom', 'Rivers'],
  Adamawa: ['Borno', 'Gombe', 'Taraba'],
  'Akwa Ibom': ['Abia', 'Cross River', 'Rivers'],
  Anambra: ['Delta', 'Kogi', 'Enugu', 'Abia', 'Imo', 'Rivers'],
  Bauchi: ['Kano', 'Jigawa', 'Yobe', 'Gombe', 'Taraba', 'Plateau', 'Kaduna'],
  Bayelsa: ['Delta', 'Rivers'],
  Benue: ['Nasarawa', 'Taraba', 'Cross River', 'Ebonyi', 'Enugu', 'Kogi'],
  Borno: ['Yobe', 'Gombe', 'Adamawa'],
  'Cross River': ['Benue', 'Ebonyi', 'Abia', 'Akwa Ibom'],
  Delta: ['Edo', 'Ondo', 'Anambra', 'Rivers', 'Bayelsa'],
  Ebonyi: ['Benue', 'Enugu', 'Abia', 'Cross River'],
  Edo: ['Kogi', 'Ondo', 'Delta', 'Anambra'],
  Ekiti: ['Kwara', 'Kogi', 'Ondo', 'Osun'],
  Enugu: ['Kogi', 'Benue', 'Ebonyi', 'Abia', 'Anambra'],
  'FCT Abuja': ['Kaduna', 'Nasarawa', 'Kogi', 'Niger'],
  Gombe: ['Bauchi', 'Yobe', 'Borno', 'Adamawa', 'Taraba'],
  Imo: ['Anambra', 'Abia', 'Rivers'],
  Jigawa: ['Kano', 'Katsina', 'Bauchi', 'Yobe'],
  Kaduna: ['Katsina', 'Kano', 'Bauchi', 'Plateau', 'Nasarawa', 'FCT Abuja', 'Niger', 'Zamfara'],
  Kano: ['Katsina', 'Jigawa', 'Bauchi', 'Kaduna'],
  Katsina: ['Zamfara', 'Kaduna', 'Kano', 'Jigawa'],
  Kebbi: ['Sokoto', 'Zamfara', 'Niger'],
  Kogi: ['FCT Abuja', 'Nasarawa', 'Benue', 'Enugu', 'Anambra', 'Edo', 'Ondo', 'Ekiti', 'Kwara', 'Niger'],
  Kwara: ['Niger', 'Kogi', 'Ekiti', 'Osun', 'Oyo'],
  Lagos: ['Ogun'],
  Nasarawa: ['Kaduna', 'Plateau', 'Taraba', 'Benue', 'Kogi', 'FCT Abuja'],
  Niger: ['Kebbi', 'Zamfara', 'Kaduna', 'FCT Abuja', 'Kogi', 'Kwara'],
  Ogun: ['Oyo', 'Osun', 'Ondo', 'Lagos'],
  Ondo: ['Ogun', 'Osun', 'Ekiti', 'Kogi', 'Edo', 'Delta'],
  Osun: ['Kwara', 'Ekiti', 'Ondo', 'Ogun', 'Oyo'],
  Oyo: ['Kwara', 'Osun', 'Ogun'],
  Plateau: ['Kaduna', 'Bauchi', 'Taraba', 'Nasarawa'],
  Rivers: ['Bayelsa', 'Delta', 'Imo', 'Abia', 'Akwa Ibom'],
  Sokoto: ['Kebbi', 'Zamfara'],
  Taraba: ['Bauchi', 'Gombe', 'Adamawa', 'Benue', 'Nasarawa', 'Plateau'],
  Yobe: ['Jigawa', 'Bauchi', 'Gombe', 'Borno'],
  Zamfara: ['Sokoto', 'Kebbi', 'Niger', 'Kaduna', 'Katsina'],
};

const STATE_CAPITAL_OR_METRO_CITY: Record<string, string> = {
  Abia: 'Aba',
  Adamawa: 'Yola',
  'Akwa Ibom': 'Uyo',
  Anambra: 'Onitsha',
  Bauchi: 'Bauchi',
  Bayelsa: 'Yenagoa',
  Benue: 'Makurdi',
  Borno: 'Maiduguri',
  'Cross River': 'Calabar',
  Delta: 'Warri',
  Ebonyi: 'Abakaliki',
  Edo: 'Benin City',
  Ekiti: 'Ado-Ekiti',
  Enugu: 'Enugu',
  'FCT Abuja': 'Abuja',
  Gombe: 'Gombe',
  Imo: 'Owerri',
  Jigawa: 'Dutse',
  Kaduna: 'Kaduna',
  Kano: 'Kano',
  Katsina: 'Katsina',
  Kebbi: 'Birnin Kebbi',
  Kogi: 'Lokoja',
  Kwara: 'Ilorin',
  Lagos: 'Lagos',
  Nasarawa: 'Lafia',
  Niger: 'Minna',
  Ogun: 'Abeokuta',
  Ondo: 'Akure',
  Osun: 'Osogbo',
  Oyo: 'Ibadan',
  Plateau: 'Jos',
  Rivers: 'Port Harcourt',
  Sokoto: 'Sokoto',
  Taraba: 'Jalingo',
  Yobe: 'Damaturu',
  Zamfara: 'Gusau',
};

const CITY_TO_STATE_ALIASES: Array<{ keywords: string[]; city: string; state: string }> = [
  { keywords: ['jos', 'terminus', 'bukuru', 'rayfield', 'katako', 'farind gada', 'farin gada', 'angwan rogo'], city: 'Jos', state: 'Plateau' },
  { keywords: ['barkin ladi', 'pankshin', 'mangu', 'shendam', 'bokkos', 'langtang'], city: 'Plateau Town', state: 'Plateau' },
  { keywords: ['abuja', 'wuse', 'garki', 'gwarinpa', 'kubwa', 'utako', 'maitama', 'asokoro', 'nyanya', 'lugbe', 'amac', 'gwagwalada', 'bwari', 'kuje'], city: 'Abuja', state: 'FCT Abuja' },
  { keywords: ['lagos', 'ikeja', 'alaba', 'balogun', 'computer village', 'lekki', 'surulere', 'yaba', 'idimu', 'alimosho', 'oshodi', 'ikorodu', 'eti-osa', 'ojo'], city: 'Lagos', state: 'Lagos' },
  { keywords: ['kano', 'sabon gari', 'kurmi', 'kantinkwari', 'kantin kwari', 'fagge', 'dala', 'tarauni', 'gwale', 'nassarawa kano', 'singer market'], city: 'Kano', state: 'Kano' },
  { keywords: ['kaduna', 'central market kaduna', 'kawo', 'barnawa', 'malali', 'chikun'], city: 'Kaduna', state: 'Kaduna' },
  { keywords: ['zaria', 'samaru', 'sabon gari zaria'], city: 'Zaria', state: 'Kaduna' },
  { keywords: ['onitsha', 'main market onitsha'], city: 'Onitsha', state: 'Anambra' },
  { keywords: ['awka', 'nnewi'], city: 'Awka', state: 'Anambra' },
  { keywords: ['aba', 'ariaria'], city: 'Aba', state: 'Abia' },
  { keywords: ['umuahia'], city: 'Umuahia', state: 'Abia' },
  { keywords: ['port harcourt', 'obio-akpor', 'mile 1', 'mile 3', 'oil mill'], city: 'Port Harcourt', state: 'Rivers' },
  { keywords: ['ibadan', 'bodija', 'dugbe', 'agodi'], city: 'Ibadan', state: 'Oyo' },
  { keywords: ['ogbomosho'], city: 'Ogbomosho', state: 'Oyo' },
  { keywords: ['benin', 'oredo', 'oba market'], city: 'Benin City', state: 'Edo' },
  { keywords: ['enugu', 'ogbete'], city: 'Enugu', state: 'Enugu' },
  { keywords: ['nsukka'], city: 'Nsukka', state: 'Enugu' },
  { keywords: ['warri', 'effurun', 'uvwie'], city: 'Warri', state: 'Delta' },
  { keywords: ['asaba'], city: 'Asaba', state: 'Delta' },
  { keywords: ['owerri'], city: 'Owerri', state: 'Imo' },
  { keywords: ['calabar'], city: 'Calabar', state: 'Cross River' },
  { keywords: ['uyo'], city: 'Uyo', state: 'Akwa Ibom' },
  { keywords: ['maiduguri', 'monday market'], city: 'Maiduguri', state: 'Borno' },
  { keywords: ['sokoto'], city: 'Sokoto', state: 'Sokoto' },
  { keywords: ['ilorin'], city: 'Ilorin', state: 'Kwara' },
  { keywords: ['minna'], city: 'Minna', state: 'Niger' },
  { keywords: ['suleja'], city: 'Suleja', state: 'Niger' },
  { keywords: ['lokoja'], city: 'Lokoja', state: 'Kogi' },
  { keywords: ['makurdi'], city: 'Makurdi', state: 'Benue' },
  { keywords: ['lafia'], city: 'Lafia', state: 'Nasarawa' },
  { keywords: ['keffi', 'karu', 'mararaba'], city: 'Keffi', state: 'Nasarawa' },
  { keywords: ['bauchi', 'wunti'], city: 'Bauchi', state: 'Bauchi' },
  { keywords: ['gombe'], city: 'Gombe', state: 'Gombe' },
  { keywords: ['yola', 'jimeta'], city: 'Yola', state: 'Adamawa' },
  { keywords: ['jalingo'], city: 'Jalingo', state: 'Taraba' },
  { keywords: ['katsina'], city: 'Katsina', state: 'Katsina' },
  { keywords: ['dutse'], city: 'Dutse', state: 'Jigawa' },
  { keywords: ['damaturu', 'potiskum'], city: 'Damaturu', state: 'Yobe' },
  { keywords: ['gusau'], city: 'Gusau', state: 'Zamfara' },
  { keywords: ['birnin kebbi'], city: 'Birnin Kebbi', state: 'Kebbi' },
  { keywords: ['abeokuta', 'ota', 'sagamu'], city: 'Abeokuta', state: 'Ogun' },
  { keywords: ['akure'], city: 'Akure', state: 'Ondo' },
  { keywords: ['osogbo', 'ife'], city: 'Osogbo', state: 'Osun' },
  { keywords: ['ado-ekiti', 'ado ekiti'], city: 'Ado-Ekiti', state: 'Ekiti' },
  { keywords: ['abakaliki'], city: 'Abakaliki', state: 'Ebonyi' },
  { keywords: ['yenagoa'], city: 'Yenagoa', state: 'Bayelsa' },
];

export function normalizeNigerianState(rawState?: string | null): string {
  const s = String(rawState || '').trim();
  if (!s) return 'Plateau';
  const lower = s.toLowerCase();
  if (lower.includes('abuja') || lower === 'fct' || lower.includes('federal capital')) {
    return 'FCT Abuja';
  }
  const exact = NIGERIA_ALL_STATES.find((st) => st.toLowerCase() === lower);
  if (exact) return exact;
  const partial = NIGERIA_ALL_STATES.find(
    (st) => lower.includes(st.toLowerCase()) || st.toLowerCase().includes(lower)
  );
  if (partial) return partial;

  for (const alias of CITY_TO_STATE_ALIASES) {
    if (alias.keywords.some((kw) => lower.includes(kw))) {
      return alias.state;
    }
  }
  return 'Plateau';
}

/**
 * Normalize an LGA or location string into a clean metro city name so e.g.
 * "Jos North" and "Jos South" both resolve to city "Jos" (Same City = ₦1,500!).
 */
export function resolveMetroCity(rawLocation?: string | null, stateHint?: string | null): string {
  const combined = `${String(rawLocation || '')} ${String(stateHint || '')}`.toLowerCase().trim();
  const cleanRaw = String(rawLocation || '').trim();

  // Check well-known city / metro clusters first
  for (const alias of CITY_TO_STATE_ALIASES) {
    if (alias.keywords.some((kw) => combined.includes(kw))) {
      // If specifically a Plateau town outside Jos, preserve town name so Same State different city works
      if (alias.city === 'Plateau Town') {
        return cleanRaw || 'Plateau';
      }
      return alias.city;
    }
  }

  // Strip directional suffixes like "North", "South", "East", "West", "Municipal"
  const stripped = cleanRaw
    .replace(/\b(north|south|east|west|central|municipal|lga|local government)\b/gi, '')
    .replace(/\(.*?\)/g, '')
    .trim();

  if (stripped.length >= 2) {
    return stripped;
  }

  const normState = normalizeNigerianState(stateHint || rawLocation);
  return STATE_CAPITAL_OR_METRO_CITY[normState] || normState;
}

export function extractOriginCityAndState(params: {
  shopState?: string | null;
  shopMarket?: string | null;
  shopLocation?: string | null;
  pickupAddress?: string | null;
}): { city: string; state: string } {
  const combined = [
    params.shopMarket,
    params.shopLocation,
    params.pickupAddress,
    params.shopState,
  ]
    .filter(Boolean)
    .join(', ');

  const lower = combined.toLowerCase();

  // First check explicit city/market aliases (e.g. "Terminus Market, Jos" -> Jos, Plateau)
  for (const alias of CITY_TO_STATE_ALIASES) {
    if (alias.keywords.some((kw) => lower.includes(kw))) {
      const city = alias.city === 'Plateau Town' ? params.shopMarket || 'Plateau' : alias.city;
      return { city, state: alias.state };
    }
  }

  const state = normalizeNigerianState(params.shopState || combined);
  const city = resolveMetroCity(params.shopMarket || params.shopLocation || state, state);
  return { city, state };
}

/**
 * Estimate total weight (kg) from cart items by parsing weight mentions in name/size/variation
 * (e.g. "50kg", "25 kg", "170g", "500g", "2L"). Default fallback is 0.5kg per unit so standard
 * small orders remain <= 10kg (₦0 extra weight fee) and heavy bulk bags add ₦1,000 per extra 10kg.
 */
export function estimateCartWeightKg(
  items: Array<{ name?: string; variation?: string; size?: string; quantity?: number; qty?: number }>
): number {
  let totalKg = 0;
  for (const it of items) {
    const qty = safeQuantity(it.quantity ?? it.qty, 1);
    const text = `${it.name || ''} ${it.variation || ''} ${it.size || ''}`.toLowerCase();

    const kgMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilo|kilogram)/i);
    const gMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:g|gm|gram)\b/i);
    const lMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|liter)\b/i);

    let unitKg = 0.5;
    if (kgMatch) {
      unitKg = Math.max(0.1, parseFloat(kgMatch[1]));
    } else if (gMatch) {
      unitKg = Math.max(0.05, parseFloat(gMatch[1]) / 1000);
    } else if (lMatch) {
      unitKg = Math.max(0.2, parseFloat(lMatch[1]));
    }
    totalKg += unitKg * qty;
  }
  return Number(totalKg.toFixed(2));
}

export interface DeliveryFeeCalculationResult {
  baseFee: number;
  weightFee: number;
  totalDeliveryFee: number;
  totalWeightKg: number;
  tier: DistanceTier;
  tierLabel: string;
  originCity: string;
  originState: string;
  destCity: string;
  destState: string;
  routeLabel: string; // e.g. "Jos to Jos"
  summaryText: string; // e.g. "Delivery: ₦1,500 (Jos to Jos)"
}

/**
 * NAZNET TRANSPORT FEE ENGINE:
 * - Same City = ₦1,500
 * - Same State different city = ₦3,000
 * - Neighbor State = ₦5,000
 * - Far State = ₦10,000
 * + Weight fee: If total weight > 10kg, add ₦1,000 per extra 10kg.
 */
export function calculateNaznetDeliveryFee(params: {
  originCity?: string | null;
  originState?: string | null;
  destLgaOrCity?: string | null;
  destState?: string | null;
  totalWeightKg?: number;
}): DeliveryFeeCalculationResult {
  const originState = normalizeNigerianState(params.originState || params.originCity);
  const originCity = resolveMetroCity(params.originCity || originState, originState);

  const destState = normalizeNigerianState(params.destState || params.destLgaOrCity);
  const destCity = resolveMetroCity(params.destLgaOrCity || destState, destState);

  let tier: DistanceTier = 'far_state';
  let baseFee = 10000;
  let tierLabel = 'Interstate (Far State)';

  const sameState = originState.toLowerCase() === destState.toLowerCase();
  const sameCity =
    sameState &&
    originCity.trim().toLowerCase() === destCity.trim().toLowerCase();

  if (sameCity) {
    tier = 'same_city';
    baseFee = 1500;
    tierLabel = 'Same City';
  } else if (sameState) {
    tier = 'same_state';
    baseFee = 3000;
    tierLabel = 'Same State (Different City)';
  } else {
    const neighbors = NIGERIA_NEIGHBOR_STATES[originState] || [];
    const isNeighbor = neighbors.some(
      (n) => n.toLowerCase() === destState.toLowerCase()
    );
    if (isNeighbor) {
      tier = 'neighbor_state';
      baseFee = 5000;
      tierLabel = 'Neighboring State';
    } else {
      tier = 'far_state';
      baseFee = 10000;
      tierLabel = 'Interstate (Far State)';
    }
  }

  const totalWeightKg = Math.max(0, Number(params.totalWeightKg ?? 0));
  const extraKg = Math.max(0, totalWeightKg - 10);
  const weightFee = extraKg > 0 ? Math.ceil(extraKg / 10) * 1000 : 0;
  const totalDeliveryFee = baseFee + weightFee;

  const routeLabel = `${originCity} to ${destCity}`;
  const summaryText = `Delivery: ₦${totalDeliveryFee.toLocaleString('en-NG')} (${routeLabel})`;

  return {
    baseFee,
    weightFee,
    totalDeliveryFee,
    totalWeightKg,
    tier,
    tierLabel,
    originCity,
    originState,
    destCity,
    destState,
    routeLabel,
    summaryText,
  };
}

export function generateTrackingCode(orderRef?: string): string {
  const rand = Math.floor(100000 + Math.random() * 900000);
  const prefix = orderRef ? orderRef.replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase() : 'DEL';
  return `NZT-${prefix}-${String(rand).slice(0, 4)}`;
}

export function createInitialDeliveryTransport(params: {
  productSubtotal: number;
  feeCalc: DeliveryFeeCalculationResult;
  address: DeliveryAddressDetails;
  paidAtIso?: string;
}): OrderTransportMetadata {
  const nowIso = params.paidAtIso || new Date().toISOString();
  const createdBeforeIso = new Date(new Date(nowIso).getTime() - 1000).toISOString();
  return {
    delivery_option: 'delivery',
    delivery_status: 'paid_escrow',
    product_subtotal: Math.max(0, Number(params.productSubtotal) || 0),
    delivery_fee: params.feeCalc.totalDeliveryFee,
    base_fee: params.feeCalc.baseFee,
    weight_fee: params.feeCalc.weightFee,
    total_weight_kg: params.feeCalc.totalWeightKg,
    distance_tier: params.feeCalc.tier,
    origin_city: params.feeCalc.originCity,
    origin_state: params.feeCalc.originState,
    dest_city: params.feeCalc.destCity,
    dest_state: params.feeCalc.destState,
    route_label: params.feeCalc.routeLabel,
    fee_breakdown: params.feeCalc.summaryText,
    address: params.address,
    rider: null,
    timeline: [
      {
        stage: 'pending_payment',
        label: 'Pending Payment',
        timestamp: createdBeforeIso,
        note: `Order created (${params.feeCalc.summaryText})`,
      },
      {
        stage: 'paid_escrow',
        label: 'Paid (Escrow)',
        timestamp: nowIso,
        note: `₦${(params.productSubtotal + params.feeCalc.totalDeliveryFee).toLocaleString('en-NG')} held in Naznet Escrow (Product ₦${params.productSubtotal.toLocaleString('en-NG')} + Delivery ₦${params.feeCalc.totalDeliveryFee.toLocaleString('en-NG')})`,
      },
    ],
    paid_at: nowIso,
    delivered_at: null,
    auto_confirm_at: null,
    completed_at: null,
    escrow_split: null,
    dispute_reason: null,
    disputed_at: null,
  };
}

/**
 * Safely extract `OrderTransportMetadata` from any raw Supabase `public.orders` row.
 */
export function extractTransportMetaFromOrderRow(row: any): OrderTransportMetadata | null {
  if (!row) return null;
  const firstItem = Array.isArray(row.items) && row.items.length > 0 ? row.items[0] : null;
  const rawTransport = firstItem?.transport || row.transport_meta || null;

  const isDelivery =
    rawTransport?.delivery_option === 'delivery' ||
    firstItem?.delivery_option === 'delivery' ||
    row.delivery_option === 'delivery';

  if (!isDelivery && !rawTransport) return null;

  if (rawTransport && typeof rawTransport === 'object') {
    const rawStatus = String(row.status || '').toLowerCase().trim();
    const isClaimedInDb =
      Boolean(row.escrow_claimed) ||
      rawStatus === 'claimed' ||
      rawStatus === 'completed' ||
      rawStatus === 'released';
    const isDisputedInDb = rawStatus === 'disputed';

    let resolvedStage: DeliveryStage =
      (rawTransport.delivery_status as DeliveryStage) || 'paid_escrow';
    if (isClaimedInDb) {
      resolvedStage = 'completed';
    } else if (isDisputedInDb) {
      resolvedStage = 'disputed';
    }

    return {
      ...rawTransport,
      delivery_option: 'delivery',
      delivery_status: resolvedStage,
      product_subtotal: safeAmount(rawTransport.product_subtotal, 0),
      delivery_fee: safeAmount(rawTransport.delivery_fee, 0),
      base_fee: safeAmount(rawTransport.base_fee, safeAmount(rawTransport.delivery_fee, 0)),
      weight_fee: safeAmount(rawTransport.weight_fee, 0),
      total_weight_kg: Number(rawTransport.total_weight_kg || 0),
      timeline: Array.isArray(rawTransport.timeline) ? rawTransport.timeline : [],
    };
  }

  // Fallback synthesizer for legacy delivery orders created before Naznet Transport
  const totalAmt = safeAmount(row.total_amount ?? row.total ?? row.escrow_amount, 0);
  const feeAmt = safeAmount(row.delivery_fee ?? firstItem?.delivery_fee, 0);
  const prodAmt = Math.max(0, totalAmt - feeAmt);
  const destState = normalizeNigerianState(firstItem?.delivery_location || row.delivery_location);
  const rawStatus = String(row.status || '').toLowerCase().trim();
  const isClaimed =
    Boolean(row.escrow_claimed) ||
    rawStatus === 'claimed' ||
    rawStatus === 'completed' ||
    rawStatus === 'released';
  const stage: DeliveryStage =
    rawStatus === 'disputed' ? 'disputed' : isClaimed ? 'completed' : 'paid_escrow';

  return {
    delivery_option: 'delivery',
    delivery_status: stage,
    product_subtotal: prodAmt,
    delivery_fee: feeAmt,
    base_fee: feeAmt,
    weight_fee: 0,
    total_weight_kg: 1,
    distance_tier: feeAmt <= 1500 ? 'same_city' : feeAmt <= 3000 ? 'same_state' : feeAmt <= 5000 ? 'neighbor_state' : 'far_state',
    origin_city: 'Seller City',
    origin_state: destState,
    dest_city: resolveMetroCity(destState, destState),
    dest_state: destState,
    route_label: `Delivery to ${destState}`,
    fee_breakdown: `Delivery: ₦${feeAmt.toLocaleString('en-NG')} (${destState})`,
    address: {
      state: destState,
      lga: firstItem?.lga || '',
      areaStreet: firstItem?.delivery_address || 'Delivery Address',
      houseNumber: '',
      phone: row.buyer_phone || firstItem?.buyer_phone || '',
      landmark: firstItem?.landmark || '',
      fullFormatted: firstItem?.delivery_address || destState,
    },
    rider: null,
    timeline: [
      {
        stage: 'paid_escrow',
        label: 'Paid (Escrow)',
        timestamp: row.created_at || new Date().toISOString(),
        note: `Escrow secured (₦${totalAmt.toLocaleString('en-NG')})`,
      },
      ...(isClaimed
        ? [
            {
              stage: 'completed' as DeliveryStage,
              label: 'Completed (Escrow Released)',
              timestamp: row.escrow_claimed_at || new Date().toISOString(),
              note: 'Escrow funds released',
            },
          ]
        : []),
    ],
    paid_at: row.created_at || null,
    delivered_at: null,
    auto_confirm_at: null,
    completed_at: isClaimed ? row.escrow_claimed_at || null : null,
    escrow_split: isClaimed
      ? {
          productAmount: prodAmt,
          deliveryFee: feeAmt,
          deliveryRecipient: 'seller_arranged',
          releasedAt: row.escrow_claimed_at || new Date().toISOString(),
        }
      : null,
    dispute_reason: null,
    disputed_at: null,
  };
}

function buildUpdatedOrderItemsWithTransport(
  existingItems: any,
  nextTransport: OrderTransportMetadata
): any[] {
  const arr = Array.isArray(existingItems) ? [...existingItems] : [];
  if (arr.length === 0) {
    return [{ transport: nextTransport, delivery_option: 'delivery', delivery_fee: nextTransport.delivery_fee }];
  }
  arr[0] = {
    ...arr[0],
    delivery_option: 'delivery',
    delivery_fee: nextTransport.delivery_fee,
    delivery_status: nextTransport.delivery_status,
    transport: nextTransport,
  };
  return arr;
}

async function updateOrderRowSchemaAdaptive(
  orderId: string,
  payload: Record<string, any>
): Promise<{ success: boolean; error?: string }> {
  const working: Record<string, any> = { ...payload };
  for (let attempt = 0; attempt < 12; attempt++) {
    const { error } = await supabase.from('orders').update(working).eq('id', orderId);
    if (!error) {
      return { success: true };
    }
    const missingCol = extractMissingOrderColumnName(String(error.message || ''));
    if (missingCol && Object.prototype.hasOwnProperty.call(working, missingCol)) {
      delete working[missingCol];
      if (Object.keys(working).length === 0) {
        return { success: false, error: error.message };
      }
      continue;
    }
    return { success: false, error: error.message || 'Failed to update order.' };
  }
  return { success: false, error: 'Failed to update order after retries.' };
}

/**
 * Advance a delivery order's status in Supabase (Seller Preparing -> Ready for Pickup -> Rider Picked Up -> On The Way -> Delivered)
 * and optionally attach Rider Name, Rider Phone, and Tracking Code.
 */
export async function updateOrderDeliveryStageInSupabase(params: {
  orderId: string;
  nextStage: Exclude<DeliveryStage, 'pending_payment' | 'completed' | 'disputed'>;
  note?: string;
  rider?: { name: string; phone: string; trackingCode: string } | null;
}): Promise<{ success: boolean; transport?: OrderTransportMetadata; error?: string }> {
  const { orderId, nextStage, note, rider } = params;
  if (!orderId) return { success: false, error: 'Missing Order ID.' };

  const { data: freshOrder, error: fetchErr } = await supabase
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (fetchErr || !freshOrder) {
    return { success: false, error: fetchErr?.message || 'Order not found in database.' };
  }

  const currentTransport = extractTransportMetaFromOrderRow(freshOrder);
  if (!currentTransport) {
    return { success: false, error: 'This order is not a delivery order.' };
  }

  if (currentTransport.delivery_status === 'completed') {
    return { success: false, error: 'Order is already completed.' };
  }
  if (currentTransport.delivery_status === 'disputed') {
    return { success: false, error: 'Order is currently in Dispute and cannot advance.' };
  }

  const nowIso = new Date().toISOString();
  const stageMeta = DELIVERY_STAGE_FLOW.find((s) => s.stage === nextStage);
  const nextRider: DeliveryRiderInfo | null = rider
    ? {
        name: rider.name.trim(),
        phone: rider.phone.trim(),
        trackingCode: rider.trackingCode.trim() || generateTrackingCode(freshOrder.order_number),
        assignedAt: nowIso,
      }
    : currentTransport.rider || null;

  const defaultNote =
    nextStage === 'ready_for_pickup'
      ? 'Seller marked package Ready for Pickup by dispatch rider'
      : nextStage === 'rider_picked_up' && nextRider
      ? `Rider ${nextRider.name} (${nextRider.phone}) picked up order • Tracking: ${nextRider.trackingCode}`
      : nextStage === 'on_the_way'
      ? `Order is On The Way to ${currentTransport.address.lga || currentTransport.dest_city}, ${currentTransport.dest_state}`
      : nextStage === 'delivered'
      ? 'Order marked Delivered — Buyer has 24h to confirm receipt or report an issue'
      : stageMeta?.description || 'Delivery status updated';

  // Ensure earlier timeline stages exist so timeline stays clean & chronological
  const existingTimeline = Array.isArray(currentTransport.timeline)
    ? [...currentTransport.timeline]
    : [];
  const filteredTimeline = existingTimeline.filter((t) => t.stage !== nextStage);
  filteredTimeline.push({
    stage: nextStage,
    label: stageMeta?.label || getDeliveryStageLabel(nextStage),
    timestamp: nowIso,
    note: note || defaultNote,
  });

  const deliveredAtIso =
    nextStage === 'delivered' ? nowIso : currentTransport.delivered_at || null;
  const autoConfirmAtIso =
    nextStage === 'delivered'
      ? new Date(new Date(nowIso).getTime() + 24 * 60 * 60 * 1000).toISOString()
      : currentTransport.auto_confirm_at || null;

  const updatedTransport: OrderTransportMetadata = {
    ...currentTransport,
    delivery_status: nextStage,
    rider: nextRider,
    timeline: filteredTimeline,
    delivered_at: deliveredAtIso,
    auto_confirm_at: autoConfirmAtIso,
  };

  const updatedItems = buildUpdatedOrderItemsWithTransport(freshOrder.items, updatedTransport);

  // Keep `status` as 'pending' (NOT 'claimed'/'delivered') so escrow remains LOCKED until Buyer confirms!
  const updRes = await updateOrderRowSchemaAdaptive(orderId, {
    items: updatedItems,
    delivery_status: nextStage,
    rider_name: nextRider?.name || null,
    rider_phone: nextRider?.phone || null,
    tracking_code: nextRider?.trackingCode || null,
    delivered_at: deliveredAtIso,
  });

  if (!updRes.success) {
    return { success: false, error: updRes.error };
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
  }

  return { success: true, transport: updatedTransport };
}

const inFlightConfirmIds = new Set<string>();

/**
 * BUYER CONFIRMS RECEIVED (OR 24H AUTO-CONFIRM):
 * Splits Escrow:
 * - Product Amount -> Seller Wallet
 * - Delivery Fee -> Rider / Transport Wallet (currently credited to Seller when Seller arranged delivery, recorded separately as "Delivery Fee: ₦X")
 * - Marks order Completed (Escrow Released)
 * - Auto-deducts product stock idempotently via `deductStockForCompletedSale`
 */
export async function confirmDeliveryAndSplitEscrowAtomic(params: {
  orderId: string;
  confirmedBy?: string;
  isAutoConfirm?: boolean;
}): Promise<{
  success: boolean;
  alreadyCompleted?: boolean;
  productAmount?: number;
  deliveryFee?: number;
  message: string;
}> {
  const { orderId, confirmedBy, isAutoConfirm } = params;
  if (!orderId) return { success: false, message: 'Missing order ID.' };

  if (inFlightConfirmIds.has(orderId)) {
    return { success: false, message: 'Confirmation already in progress...' };
  }
  inFlightConfirmIds.add(orderId);

  try {
    const { data: freshOrder, error: orderErr } = await supabase
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (orderErr || !freshOrder) {
      return { success: false, message: orderErr?.message || 'Order not found.' };
    }

    const rawStatus = String(freshOrder.status || '').toLowerCase().trim();
    if (
      Boolean(freshOrder.escrow_claimed) ||
      rawStatus === 'claimed' ||
      rawStatus === 'completed' ||
      rawStatus === 'released'
    ) {
      return {
        success: true,
        alreadyCompleted: true,
        message: 'Order already confirmed and escrow released.',
      };
    }

    if (rawStatus === 'disputed') {
      return {
        success: false,
        message: 'This order is in Dispute — Escrow is frozen and cannot be released.',
      };
    }

    const currentTransport = extractTransportMetaFromOrderRow(freshOrder);
    const totalEscrow = safeAmount(
      freshOrder.escrow_amount ?? freshOrder.total_amount ?? freshOrder.total,
      0
    );
    const deliveryFee = Math.min(
      totalEscrow,
      safeAmount(currentTransport?.delivery_fee ?? freshOrder.delivery_fee, 0)
    );
    const productAmount = Math.max(0, totalEscrow - deliveryFee);

    // Resolve target shop row
    const firstItem = Array.isArray(freshOrder.items) ? freshOrder.items[0] : null;
    const targetShopId =
      (isValidUuid(freshOrder.shop_id) ? freshOrder.shop_id : null) ||
      (isValidUuid(firstItem?.shop_id) ? firstItem.shop_id : null);
    const targetSellerId =
      (isValidUuid(freshOrder.seller_id) ? freshOrder.seller_id : null) ||
      (isValidUuid(freshOrder.merchant_id) ? freshOrder.merchant_id : null) ||
      (isValidUuid(firstItem?.seller_id) ? firstItem.seller_id : null);

    let freshShop: any = null;
    if (targetShopId) {
      const { data } = await supabase.from('shops').select('*').eq('id', targetShopId).maybeSingle();
      freshShop = data;
    }
    if (!freshShop && targetSellerId) {
      const { data } = await supabase
        .from('shops')
        .select('*')
        .eq('owner_id', targetSellerId)
        .maybeSingle();
      freshShop = data;
    }

    const nowIso = new Date().toISOString();
    const shortRef = freshOrder.order_number || `#${String(orderId).slice(0, 8)}`;

    // 1. Credit Seller Shop Wallet with Product Amount + Seller-Arranged Delivery Fee (separated in audit ledger)
    let shopSnapshotBefore: Record<string, any> | null = null;
    let prevAvail = 0;
    let afterProductAvail = 0;
    let afterDeliveryAvail = 0;

    if (freshShop?.id) {
      prevAvail = readShopAvailableFromRow(freshShop);
      const prevShopBal = safeAmount(freshShop.shop_balance ?? prevAvail, prevAvail);
      const prevLegacyBal = safeAmount(freshShop.balance ?? prevAvail, prevAvail);
      const prevDelivered = safeAmount(freshShop.delivered_earnings, 0);
      const prevPending = safeAmount(freshShop.pending_escrow ?? freshShop.pending_balance, 0);

      afterProductAvail = prevAvail + productAmount;
      afterDeliveryAvail = afterProductAvail + deliveryFee;
      const nextShopBal = prevShopBal + totalEscrow;
      const nextLegacyBal = prevLegacyBal + totalEscrow;
      const nextDelivered = prevDelivered + totalEscrow;
      const nextPending = Math.max(0, prevPending - totalEscrow);

      shopSnapshotBefore = {
        shop_balance: freshShop.shop_balance ?? prevShopBal,
        available_balance: freshShop.available_balance ?? prevAvail,
        shop_available_balance: freshShop.shop_available_balance ?? prevAvail,
        balance: freshShop.balance ?? prevLegacyBal,
        delivered_earnings: freshShop.delivered_earnings ?? prevDelivered,
        pending_escrow: freshShop.pending_escrow ?? prevPending,
        pending_balance: freshShop.pending_balance ?? prevPending,
      };

      const creditRes = await updateShopRowSchemaAdaptive(freshShop.id, {
        pending_escrow: nextPending,
        pending_balance: nextPending,
        shop_balance: nextShopBal,
        available_balance: afterDeliveryAvail,
        shop_available_balance: afterDeliveryAvail,
        balance: nextLegacyBal,
        delivered_earnings: nextDelivered,
      });

      if (creditRes.error) {
        return {
          success: false,
          message: `Failed to credit seller wallet: ${creditRes.error.message}`,
        };
      }
    }

    // 2. Build completed transport metadata with Escrow Split breakdown
    const splitInfo: DeliveryEscrowSplit = {
      productAmount,
      deliveryFee,
      deliveryRecipient: 'seller_arranged',
      releasedAt: nowIso,
      autoConfirmed: Boolean(isAutoConfirm),
    };

    let updatedItems = freshOrder.items;
    if (currentTransport) {
      const timeline = Array.isArray(currentTransport.timeline)
        ? [...currentTransport.timeline]
        : [];
      if (!timeline.some((t) => t.stage === 'delivered')) {
        timeline.push({
          stage: 'delivered',
          label: 'Delivered',
          timestamp: currentTransport.delivered_at || nowIso,
          note: 'Package delivered to buyer location',
        });
      }
      timeline.push({
        stage: 'completed',
        label: 'Completed (Escrow Released)',
        timestamp: nowIso,
        note: isAutoConfirm
          ? `Auto-confirmed after 24h — Product ₦${productAmount.toLocaleString('en-NG')} to Seller, Delivery Fee ₦${deliveryFee.toLocaleString('en-NG')} released`
          : `Buyer confirmed receipt — Product ₦${productAmount.toLocaleString('en-NG')} to Seller, Delivery Fee ₦${deliveryFee.toLocaleString('en-NG')} separated`,
      });

      const nextTransport: OrderTransportMetadata = {
        ...currentTransport,
        delivery_status: 'completed',
        delivered_at: currentTransport.delivered_at || nowIso,
        completed_at: nowIso,
        escrow_split: splitInfo,
        timeline,
      };
      updatedItems = buildUpdatedOrderItemsWithTransport(freshOrder.items, nextTransport);
    }

    // 3. Update order row to Completed / Claimed
    const orderUpd = await updateOrderRowSchemaAdaptive(orderId, {
      status: 'claimed',
      escrow_claimed: true,
      escrow_claimed_at: nowIso,
      escrow_released_amount: totalEscrow,
      escrow_code_entered_by: confirmedBy || (isAutoConfirm ? 'auto_24h_confirm' : 'buyer_confirm'),
      escrow_code_entered_at: nowIso,
      delivery_status: 'completed',
      items: updatedItems,
    });

    if (!orderUpd.success) {
      if (freshShop?.id && shopSnapshotBefore) {
        await updateShopRowSchemaAdaptive(freshShop.id, shopSnapshotBefore);
      }
      return {
        success: false,
        message: orderUpd.error || 'Failed to update order status.',
      };
    }

    // 4. Insert separated Wallet Ledger audit rows (Product Payment + Delivery Fee)
    if (freshShop?.id) {
      if (productAmount > 0) {
        await insertWalletTransactionAtomic({
          shopId: freshShop.id,
          userId: freshShop.owner_id || targetSellerId || undefined,
          orderId: String(orderId),
          type: 'escrow_claim',
          amount: productAmount,
          balanceBefore: prevAvail,
          balanceAfter: afterProductAvail,
          description: `Order ${shortRef} Product Payment Released (${isAutoConfirm ? '24h Auto-Confirm' : 'Buyer Confirmed'})`,
        });
      }
      if (deliveryFee > 0) {
        await insertWalletTransactionAtomic({
          shopId: freshShop.id,
          userId: freshShop.owner_id || targetSellerId || undefined,
          orderId: String(orderId),
          type: 'escrow_claim',
          amount: deliveryFee,
          balanceBefore: afterProductAvail,
          balanceAfter: afterDeliveryAvail,
          description: `Delivery Fee: ₦${deliveryFee.toLocaleString('en-NG')} for Order ${shortRef} (${currentTransport?.route_label || 'Transport / Rider'})`,
        });
      }
    }

    // 4b. Automatically credit referrer ₦50 on buyer's FIRST completed purchase (idempotent)
    const buyerUid = String(freshOrder.buyer_id || freshOrder.user_id || '').trim();
    if (buyerUid && isValidUuid(buyerUid)) {
      qualifyReferralAfterSaleInSupabase(buyerUid, {
        forceOrderCompleted: true,
        orderId: String(orderId),
      }).catch((refErr) => {
        console.warn('Non-blocking referral qualification note after delivery confirm:', refErr);
      });
    }

    // 5. Auto-deduct product stock idempotently on completion
    try {
      const saleItems: SaleStockLineItem[] =
        Array.isArray(freshOrder.items) && freshOrder.items.length > 0
          ? freshOrder.items.map((it: any) => ({
              productId: it?.productId ?? it?.product_id ?? it?.id ?? null,
              name: it?.name || it?.product_name || freshOrder.product_name || null,
              qty: Number(it?.qty ?? it?.quantity ?? 1) || 1,
            }))
          : [
              {
                productId: freshOrder.product_id ?? null,
                name: freshOrder.product_name || null,
                qty: Number(freshOrder.quantity ?? 1) || 1,
              },
            ];

      const firstMeta =
        Array.isArray(freshOrder.items) && freshOrder.items.length > 0
          ? freshOrder.items[0]
          : null;

      await deductStockForCompletedSale({
        shopId: freshShop?.id || targetShopId || null,
        reference: shortRef,
        altReferences: [
          String(freshOrder.id || ''),
          freshOrder.order_number ? String(freshOrder.order_number) : null,
          freshOrder.invoice_number ? String(freshOrder.invoice_number) : null,
          firstMeta?.reference ? String(firstMeta.reference) : null,
        ],
        referenceType: 'order',
        items: saleItems,
        completedAt: nowIso,
      });
    } catch (stockErr) {
      console.warn('Non-blocking delivery stock deduction note:', stockErr);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
    }

    return {
      success: true,
      productAmount,
      deliveryFee,
      message: `Order Confirmed ✓ Product ₦${productAmount.toLocaleString('en-NG')} to Seller + Delivery Fee ₦${deliveryFee.toLocaleString('en-NG')} released!`,
    };
  } finally {
    inFlightConfirmIds.delete(orderId);
  }
}

/**
 * BUYER REPORTS PROBLEM ("Kaya bai yi ba") -> Opens Dispute, Escrow stays FROZEN (NOT released).
 */
export async function disputeDeliveryOrderInSupabase(params: {
  orderId: string;
  reason: string;
}): Promise<{ success: boolean; error?: string }> {
  const { orderId, reason } = params;
  const cleanReason = reason.trim();
  if (!orderId || !cleanReason) {
    return { success: false, error: 'Please describe the problem with your order.' };
  }

  const { data: freshOrder, error: fetchErr } = await supabase
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (fetchErr || !freshOrder) {
    return { success: false, error: fetchErr?.message || 'Order not found.' };
  }

  const nowIso = new Date().toISOString();
  const currentTransport = extractTransportMetaFromOrderRow(freshOrder);

  let updatedItems = freshOrder.items;
  if (currentTransport) {
    const timeline = Array.isArray(currentTransport.timeline)
      ? [...currentTransport.timeline]
      : [];
    timeline.push({
      stage: 'disputed',
      label: 'Disputed (Kaya bai yi ba)',
      timestamp: nowIso,
      note: `Buyer reported problem: "${cleanReason}" — Escrow FROZEN`,
    });
    const nextTransport: OrderTransportMetadata = {
      ...currentTransport,
      delivery_status: 'disputed',
      dispute_reason: cleanReason,
      disputed_at: nowIso,
      timeline,
    };
    updatedItems = buildUpdatedOrderItemsWithTransport(freshOrder.items, nextTransport);
  }

  const updRes = await updateOrderRowSchemaAdaptive(orderId, {
    status: 'disputed',
    delivery_status: 'disputed',
    dispute_reason: cleanReason,
    items: updatedItems,
  });

  if (!updRes.success) {
    return { success: false, error: updRes.error };
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
  }

  return { success: true };
}

/**
 * 24-HOUR AUTO-CONFIRM CHECKER:
 * If Buyer has not confirmed within 24h after Delivered (and order is not Disputed),
 * automatically confirm and release Escrow!
 */
export async function checkAndAutoConfirmExpiredDeliveries(
  rawOrders: any[]
): Promise<{ autoConfirmedCount: number }> {
  if (!Array.isArray(rawOrders) || rawOrders.length === 0) {
    return { autoConfirmedCount: 0 };
  }

  const nowMs = Date.now();
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  let autoConfirmedCount = 0;

  for (const row of rawOrders) {
    if (!row?.id) continue;
    const transport = extractTransportMetaFromOrderRow(row);
    if (!transport) continue;
    if (transport.delivery_status !== 'delivered') continue;
    if (!transport.delivered_at) continue;

    const deliveredMs = new Date(transport.delivered_at).getTime();
    if (Number.isNaN(deliveredMs)) continue;

    if (nowMs - deliveredMs >= TWENTY_FOUR_HOURS_MS) {
      const res = await confirmDeliveryAndSplitEscrowAtomic({
        orderId: String(row.id),
        confirmedBy: 'auto_24h',
        isAutoConfirm: true,
      });
      if (res.success && !res.alreadyCompleted) {
        autoConfirmedCount += 1;
      }
    }
  }

  return { autoConfirmedCount };
}

export function formatAutoConfirmCountdown(deliveredAt?: string | null): string | null {
  if (!deliveredAt) return null;
  const deliveredMs = new Date(deliveredAt).getTime();
  if (Number.isNaN(deliveredMs)) return null;
  const deadlineMs = deliveredMs + 24 * 60 * 60 * 1000;
  const remainingMs = deadlineMs - Date.now();
  if (remainingMs <= 0) return 'Auto-confirming now...';
  const hours = Math.floor(remainingMs / (60 * 60 * 1000));
  const mins = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
  return `${hours}h ${mins}m left before 24h auto-confirm`;
}

export function formatTimelineTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-NG', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
