import { DataPlan, NetworkType } from '../types';
import { DATA_PLANS } from '../data/mockData';

export interface PricingItem {
  id: number;
  network: 'MTN' | 'Airtel' | 'Glo' | '9mobile' | string;
  plan: string;
  type: 'SME' | 'Gifting' | 'Corporate' | string;
  providerCost: number;
  sellingPrice: number;
}

export const DEFAULT_PRICING: PricingItem[] = [
  // MTN SME - Cheap
  { id: 1, network: 'MTN', plan: '500MB', type: 'SME', providerCost: 150, sellingPrice: 200 },
  { id: 2, network: 'MTN', plan: '1GB', type: 'SME', providerCost: 250, sellingPrice: 300 },
  { id: 3, network: 'MTN', plan: '2GB', type: 'SME', providerCost: 500, sellingPrice: 580 },
  { id: 4, network: 'MTN', plan: '5GB', type: 'SME', providerCost: 1250, sellingPrice: 1350 },
  { id: 5, network: 'MTN', plan: '10GB', type: 'SME', providerCost: 2300, sellingPrice: 2500 },

  // MTN GIFTING - Fast
  { id: 6, network: 'MTN', plan: '1GB', type: 'Gifting', providerCost: 280, sellingPrice: 350 },
  { id: 7, network: 'MTN', plan: '2GB', type: 'Gifting', providerCost: 600, sellingPrice: 680 },
  { id: 8, network: 'MTN', plan: '5GB', type: 'Gifting', providerCost: 1400, sellingPrice: 1550 },

  // MTN CORPORATE - Premium
  { id: 9, network: 'MTN', plan: '1GB', type: 'Corporate', providerCost: 320, sellingPrice: 400 },
  { id: 10, network: 'MTN', plan: '2GB', type: 'Corporate', providerCost: 700, sellingPrice: 780 },
  { id: 11, network: 'MTN', plan: '5GB', type: 'Corporate', providerCost: 1650, sellingPrice: 1800 },
  { id: 12, network: 'MTN', plan: '10GB', type: 'Corporate', providerCost: 3100, sellingPrice: 3400 },

  // Airtel SME
  { id: 13, network: 'Airtel', plan: '500MB', type: 'SME', providerCost: 170, sellingPrice: 220 },
  { id: 14, network: 'Airtel', plan: '1GB', type: 'SME', providerCost: 250, sellingPrice: 300 },
  { id: 15, network: 'Airtel', plan: '2GB', type: 'SME', providerCost: 500, sellingPrice: 600 },
  { id: 16, network: 'Airtel', plan: '5GB', type: 'SME', providerCost: 1250, sellingPrice: 1400 },

  // Airtel Gifting
  { id: 17, network: 'Airtel', plan: '1GB', type: 'Gifting', providerCost: 300, sellingPrice: 350 },
  { id: 18, network: 'Airtel', plan: '2GB', type: 'Gifting', providerCost: 600, sellingPrice: 700 },
  { id: 19, network: 'Airtel', plan: '5GB', type: 'Gifting', providerCost: 1400, sellingPrice: 1600 },

  // Airtel Corporate
  { id: 20, network: 'Airtel', plan: '1GB', type: 'Corporate', providerCost: 340, sellingPrice: 400 },
  { id: 21, network: 'Airtel', plan: '2GB', type: 'Corporate', providerCost: 700, sellingPrice: 800 },
  { id: 22, network: 'Airtel', plan: '5GB', type: 'Corporate', providerCost: 1650, sellingPrice: 1900 },

  // Glo SME
  { id: 23, network: 'Glo', plan: '1GB', type: 'SME', providerCost: 230, sellingPrice: 280 },
  { id: 24, network: 'Glo', plan: '2GB', type: 'SME', providerCost: 480, sellingPrice: 560 },
  { id: 25, network: 'Glo', plan: '5GB', type: 'SME', providerCost: 1200, sellingPrice: 1350 },

  // Glo Gifting
  { id: 26, network: 'Glo', plan: '1GB', type: 'Gifting', providerCost: 270, sellingPrice: 330 },
  { id: 27, network: 'Glo', plan: '2GB', type: 'Gifting', providerCost: 550, sellingPrice: 650 },
  { id: 28, network: 'Glo', plan: '5GB', type: 'Gifting', providerCost: 1300, sellingPrice: 1500 },

  // Glo Corporate
  { id: 29, network: 'Glo', plan: '1GB', type: 'Corporate', providerCost: 320, sellingPrice: 380 },
  { id: 30, network: 'Glo', plan: '2GB', type: 'Corporate', providerCost: 650, sellingPrice: 750 },
  { id: 31, network: 'Glo', plan: '5GB', type: 'Corporate', providerCost: 1500, sellingPrice: 1750 },

  // 9mobile SME
  { id: 32, network: '9mobile', plan: '1GB', type: 'SME', providerCost: 250, sellingPrice: 300 },
  { id: 33, network: '9mobile', plan: '2GB', type: 'SME', providerCost: 510, sellingPrice: 600 },
  { id: 34, network: '9mobile', plan: '5GB', type: 'SME', providerCost: 1280, sellingPrice: 1450 },

  // 9mobile Gifting
  { id: 35, network: '9mobile', plan: '1GB', type: 'Gifting', providerCost: 290, sellingPrice: 360 },
  { id: 36, network: '9mobile', plan: '2GB', type: 'Gifting', providerCost: 580, sellingPrice: 700 },

  // 9mobile Corporate
  { id: 37, network: '9mobile', plan: '1GB', type: 'Corporate', providerCost: 340, sellingPrice: 400 },
  { id: 38, network: '9mobile', plan: '2GB', type: 'Corporate', providerCost: 680, sellingPrice: 790 },
  { id: 39, network: '9mobile', plan: '5GB', type: 'Corporate', providerCost: 1600, sellingPrice: 1850 },
];

/**
 * Gets the current pricing list from localStorage ('naznet_pricing')
 * Includes auto-migration: if old data has no type, sets type='Gifting'
 * and duplicates for SME and Corporate with differentiated pricing.
 */
export function getPricingList(): PricingItem[] {
  try {
    const raw = localStorage.getItem('naznet_pricing');
    if (!raw) {
      localStorage.setItem('naznet_pricing', JSON.stringify(DEFAULT_PRICING));
      return DEFAULT_PRICING;
    }
    const parsed: any[] = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      localStorage.setItem('naznet_pricing', JSON.stringify(DEFAULT_PRICING));
      return DEFAULT_PRICING;
    }

    let needsMigration = false;
    let migratedList: PricingItem[] = [];

    // Auto-migration check: If old data has no type field
    const hasAnyMissingType = parsed.some((p) => !p.type);
    if (hasAnyMissingType) {
      needsMigration = true;
      let nextId = 500;
      for (const item of parsed) {
        if (!item.type) {
          // Gifting as default
          const giftingItem: PricingItem = {
            id: item.id || nextId++,
            network: item.network,
            plan: item.plan,
            type: 'Gifting',
            providerCost: item.providerCost,
            sellingPrice: item.sellingPrice,
          };
          // SME: cheap
          const smeItem: PricingItem = {
            id: nextId++,
            network: item.network,
            plan: item.plan,
            type: 'SME',
            providerCost: Math.max(50, Math.round(item.providerCost * 0.9)),
            sellingPrice: Math.max(60, Math.round(item.sellingPrice * 0.92)),
          };
          // Corporate: premium
          const corpItem: PricingItem = {
            id: nextId++,
            network: item.network,
            plan: item.plan,
            type: 'Corporate',
            providerCost: Math.round(item.providerCost * 1.15),
            sellingPrice: Math.round(item.sellingPrice * 1.18),
          };
          migratedList.push(smeItem, giftingItem, corpItem);
        } else {
          migratedList.push(item);
        }
      }
    } else {
      migratedList = parsed.map((item) => ({
        ...item,
        type: item.type || 'SME',
      }));
    }

    // Ensure all default items exist
    for (const def of DEFAULT_PRICING) {
      const exists = migratedList.some(
        (p) =>
          p.network.toLowerCase() === def.network.toLowerCase() &&
          p.plan.toLowerCase().replace(/\s+/g, '') === def.plan.toLowerCase().replace(/\s+/g, '') &&
          (p.type || '').toLowerCase() === def.type.toLowerCase()
      );
      if (!exists) {
        migratedList.push(def);
        needsMigration = true;
      }
    }

    if (needsMigration) {
      localStorage.setItem('naznet_pricing', JSON.stringify(migratedList));
    }

    return migratedList;
  } catch {
    return DEFAULT_PRICING;
  }
}

/**
 * Updates selling price for a specific pricing item
 * When Update is clicked for one type, ONLY that type's price is updated
 */
export function updatePricingItem(
  id: number,
  newSellingPrice: number
): { success: boolean; item?: PricingItem; profit: number } {
  try {
    const list = getPricingList();
    const index = list.findIndex((p) => p.id === id);
    if (index === -1) {
      return { success: false, profit: 0 };
    }

    const item = { ...list[index] };
    item.sellingPrice = Math.max(0, Number(newSellingPrice) || 0);
    list[index] = item;

    localStorage.setItem('naznet_pricing', JSON.stringify(list));
    const profit = item.sellingPrice - item.providerCost;

    // Sync to `naznet_data_plans` as well so Mobile App Buy Data gets updated immediately
    try {
      const dataPlansRaw = localStorage.getItem('naznet_data_plans');
      if (dataPlansRaw) {
        const dataPlans = JSON.parse(dataPlansRaw);
        if (Array.isArray(dataPlans)) {
          const dpIndex = dataPlans.findIndex(
            (dp) =>
              dp.network.toLowerCase() === item.network.toLowerCase() &&
              (dp.type || '').toLowerCase() === item.type.toLowerCase() &&
              dp.size.toLowerCase().replace(/\s+/g, '') === item.plan.toLowerCase().replace(/\s+/g, '')
          );
          if (dpIndex !== -1) {
            dataPlans[dpIndex].price = item.sellingPrice;
            localStorage.setItem('naznet_data_plans', JSON.stringify(dataPlans));
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('naznet_data_plans_updated', {
                  detail: { plan: dataPlans[dpIndex], profit },
                })
              );
            }
          }
        }
      }
    } catch {}

    // Dispatch custom event for immediate UI sync across components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_pricing_updated', { detail: { item, profit } }));
    }

    return { success: true, item, profit };
  } catch {
    return { success: false, profit: 0 };
  }
}

/**
 * Resolves dynamic selling price and provider cost for a given network, plan size, and data type
 */
export function getPlanPricing(
  network: string,
  planSize: string,
  dataType?: string,
  fallbackPrice?: number
): { sellingPrice: number; providerCost: number; profit: number } {
  const list = getPricingList();
  const cleanNetwork = network.toLowerCase();
  const cleanSize = planSize.toLowerCase().replace(/\s+/g, '');
  const cleanType = (dataType || 'SME').toLowerCase();

  const match = list.find(
    (p) =>
      p.network.toLowerCase() === cleanNetwork &&
      p.plan.toLowerCase().replace(/\s+/g, '') === cleanSize &&
      (p.type || '').toLowerCase() === cleanType
  );

  if (match) {
    return {
      sellingPrice: match.sellingPrice,
      providerCost: match.providerCost,
      profit: match.sellingPrice - match.providerCost,
    };
  }

  // Fallback: search by network & plan size without type
  const fallbackMatch = list.find(
    (p) =>
      p.network.toLowerCase() === cleanNetwork &&
      p.plan.toLowerCase().replace(/\s+/g, '') === cleanSize
  );

  if (fallbackMatch) {
    return {
      sellingPrice: fallbackMatch.sellingPrice,
      providerCost: fallbackMatch.providerCost,
      profit: fallbackMatch.sellingPrice - fallbackMatch.providerCost,
    };
  }

  const basePrice = fallbackPrice || 300;
  const estimatedCost = Math.round(basePrice * 0.82);
  return {
    sellingPrice: basePrice,
    providerCost: estimatedCost,
    profit: basePrice - estimatedCost,
  };
}

/**
 * Generates dynamic DataPlan list for Mobile App reading prices from `naznet_pricing`
 */
export function getDynamicDataPlans(network: NetworkType, dataType?: string): DataPlan[] {
  const basePlans = DATA_PLANS[network] || DATA_PLANS.MTN;
  const pricingList = getPricingList();
  const cleanType = (dataType || 'SME').toLowerCase();

  return basePlans.map((bp) => {
    const match = pricingList.find(
      (p) =>
        p.network.toLowerCase() === network.toLowerCase() &&
        p.plan.toLowerCase().replace(/\s+/g, '') === bp.size.toLowerCase().replace(/\s+/g, '') &&
        (p.type || '').toLowerCase() === cleanType
    );

    if (match) {
      return {
        ...bp,
        type: match.type,
        planType: match.type,
        price: match.sellingPrice,
        providerCost: match.providerCost,
      };
    }
    return bp;
  });
}
