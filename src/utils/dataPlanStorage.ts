import { DataPlan } from '../types';

export interface StoredDataPlan {
  id: number;
  network: 'MTN' | 'Airtel' | 'Glo' | '9mobile' | string;
  type: 'SME' | 'Gifting' | 'Corporate' | string;
  size: string;
  price: number;
  providerCost: number;
  validity?: string;
}

export const DEFAULT_DATA_PLANS: StoredDataPlan[] = [
  // MTN SME - Cheap
  { id: 1, network: 'MTN', type: 'SME', size: '500MB', price: 200, providerCost: 150, validity: '30 Days' },
  { id: 2, network: 'MTN', type: 'SME', size: '1GB', price: 300, providerCost: 250, validity: '30 Days' },
  { id: 3, network: 'MTN', type: 'SME', size: '2GB', price: 580, providerCost: 500, validity: '30 Days' },
  { id: 4, network: 'MTN', type: 'SME', size: '5GB', price: 1350, providerCost: 1250, validity: '30 Days' },
  { id: 5, network: 'MTN', type: 'SME', size: '10GB', price: 2500, providerCost: 2300, validity: '30 Days' },

  // MTN GIFTING - Fast
  { id: 6, network: 'MTN', type: 'Gifting', size: '1GB', price: 350, providerCost: 280, validity: '30 Days' },
  { id: 7, network: 'MTN', type: 'Gifting', size: '2GB', price: 680, providerCost: 600, validity: '30 Days' },
  { id: 8, network: 'MTN', type: 'Gifting', size: '5GB', price: 1550, providerCost: 1400, validity: '30 Days' },

  // MTN CORPORATE - Premium, never expires quickly
  { id: 9, network: 'MTN', type: 'Corporate', size: '1GB', price: 400, providerCost: 320, validity: '30 Days' },
  { id: 10, network: 'MTN', type: 'Corporate', size: '2GB', price: 780, providerCost: 700, validity: '30 Days' },
  { id: 11, network: 'MTN', type: 'Corporate', size: '5GB', price: 1800, providerCost: 1650, validity: '30 Days' },
  { id: 12, network: 'MTN', type: 'Corporate', size: '10GB', price: 3500, providerCost: 3200, validity: '30 Days' },

  // Airtel
  { id: 13, network: 'Airtel', type: 'SME', size: '500MB', price: 220, providerCost: 170, validity: '30 Days' },
  { id: 14, network: 'Airtel', type: 'SME', size: '1GB', price: 300, providerCost: 250, validity: '30 Days' },
  { id: 15, network: 'Airtel', type: 'SME', size: '2GB', price: 600, providerCost: 500, validity: '30 Days' },
  { id: 16, network: 'Airtel', type: 'SME', size: '5GB', price: 1400, providerCost: 1250, validity: '30 Days' },
  { id: 17, network: 'Airtel', type: 'Gifting', size: '1GB', price: 350, providerCost: 300, validity: '30 Days' },
  { id: 18, network: 'Airtel', type: 'Gifting', size: '2GB', price: 700, providerCost: 600, validity: '30 Days' },
  { id: 19, network: 'Airtel', type: 'Gifting', size: '5GB', price: 1600, providerCost: 1400, validity: '30 Days' },
  { id: 20, network: 'Airtel', type: 'Corporate', size: '1GB', price: 400, providerCost: 340, validity: '30 Days' },
  { id: 21, network: 'Airtel', type: 'Corporate', size: '2GB', price: 800, providerCost: 700, validity: '30 Days' },
  { id: 22, network: 'Airtel', type: 'Corporate', size: '5GB', price: 1900, providerCost: 1650, validity: '30 Days' },

  // Glo
  { id: 23, network: 'Glo', type: 'SME', size: '1GB', price: 280, providerCost: 230, validity: '30 Days' },
  { id: 24, network: 'Glo', type: 'SME', size: '2GB', price: 560, providerCost: 480, validity: '30 Days' },
  { id: 25, network: 'Glo', type: 'SME', size: '5GB', price: 1350, providerCost: 1200, validity: '30 Days' },
  { id: 26, network: 'Glo', type: 'Gifting', size: '1GB', price: 330, providerCost: 270, validity: '30 Days' },
  { id: 27, network: 'Glo', type: 'Gifting', size: '2GB', price: 650, providerCost: 550, validity: '30 Days' },
  { id: 28, network: 'Glo', type: 'Gifting', size: '5GB', price: 1500, providerCost: 1300, validity: '30 Days' },
  { id: 29, network: 'Glo', type: 'Corporate', size: '1GB', price: 380, providerCost: 320, validity: '30 Days' },
  { id: 30, network: 'Glo', type: 'Corporate', size: '2GB', price: 750, providerCost: 650, validity: '30 Days' },
  { id: 31, network: 'Glo', type: 'Corporate', size: '5GB', price: 1750, providerCost: 1500, validity: '30 Days' },

  // 9mobile
  { id: 32, network: '9mobile', type: 'SME', size: '1GB', price: 300, providerCost: 250, validity: '30 Days' },
  { id: 33, network: '9mobile', type: 'SME', size: '2GB', price: 600, providerCost: 510, validity: '30 Days' },
  { id: 34, network: '9mobile', type: 'SME', size: '5GB', price: 1450, providerCost: 1280, validity: '30 Days' },
  { id: 35, network: '9mobile', type: 'Gifting', size: '1GB', price: 360, providerCost: 290, validity: '30 Days' },
  { id: 36, network: '9mobile', type: 'Gifting', size: '2GB', price: 700, providerCost: 580, validity: '30 Days' },
  { id: 37, network: '9mobile', type: 'Corporate', size: '1GB', price: 400, providerCost: 340, validity: '30 Days' },
  { id: 38, network: '9mobile', type: 'Corporate', size: '2GB', price: 790, providerCost: 680, validity: '30 Days' },
  { id: 39, network: '9mobile', type: 'Corporate', size: '5GB', price: 1850, providerCost: 1600, validity: '30 Days' },
];

/**
 * Loads all data plans from localStorage ('naznet_data_plans')
 */
export function getAllDataPlans(): StoredDataPlan[] {
  try {
    let plans: StoredDataPlan[];
    const raw = localStorage.getItem('naznet_data_plans');
    if (!raw) {
      plans = DEFAULT_DATA_PLANS;
      localStorage.setItem('naznet_data_plans', JSON.stringify(DEFAULT_DATA_PLANS));
    } else {
      const parsed: StoredDataPlan[] = JSON.parse(raw);
      plans = Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_DATA_PLANS;
    }

    // Live merge prices from naznet_pricing if present
    const pricingRaw = localStorage.getItem('naznet_pricing');
    if (pricingRaw) {
      const pricingList = JSON.parse(pricingRaw);
      if (Array.isArray(pricingList)) {
        plans = plans.map((p) => {
          const match = pricingList.find(
            (pr: any) =>
              pr.network.toLowerCase() === p.network.toLowerCase() &&
              (pr.type || '').toLowerCase() === p.type.toLowerCase() &&
              pr.plan.toLowerCase().replace(/\s+/g, '') === p.size.toLowerCase().replace(/\s+/g, '')
          );
          if (match && match.sellingPrice) {
            return {
              ...p,
              price: match.sellingPrice,
              providerCost: match.providerCost !== undefined ? match.providerCost : p.providerCost,
            };
          }
          return p;
        });
      }
    }

    return plans;
  } catch {
    return DEFAULT_DATA_PLANS;
  }
}

/**
 * Filters data plans by network and dataType (SME / Gifting / Corporate)
 */
export function getDataPlansByNetworkAndType(network: string, dataType: string): StoredDataPlan[] {
  const all = getAllDataPlans();
  const cleanNet = (network || 'MTN').toLowerCase();
  const cleanType = (dataType || 'SME').toLowerCase();

  const filtered = all.filter(
    (p) =>
      p.network.toLowerCase() === cleanNet &&
      p.type.toLowerCase() === cleanType
  );

  // Fallback: if empty for some reason, return all for that network
  if (filtered.length === 0) {
    return all.filter((p) => p.network.toLowerCase() === cleanNet);
  }

  return filtered;
}

/**
 * Updates selling price for a data plan in `naznet_data_plans`
 */
export function updateDataPlanPrice(
  id: number,
  newPrice: number
): { success: boolean; plan?: StoredDataPlan; profit: number } {
  try {
    const all = getAllDataPlans();
    const index = all.findIndex((p) => p.id === id);
    if (index === -1) {
      return { success: false, profit: 0 };
    }

    const plan = all[index];
    plan.price = Math.max(0, Number(newPrice) || 0);
    all[index] = plan;

    localStorage.setItem('naznet_data_plans', JSON.stringify(all));
    const profit = plan.price - plan.providerCost;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_data_plans_updated', { detail: { plan, profit } }));
    }

    return { success: true, plan, profit };
  } catch {
    return { success: false, profit: 0 };
  }
}

/**
 * Converts a StoredDataPlan to the standard DataPlan interface
 */
export function toDataPlan(sp: StoredDataPlan): DataPlan {
  return {
    id: String(sp.id),
    network: sp.network as any,
    planType: sp.type as any,
    type: sp.type,
    size: sp.size,
    price: sp.price,
    providerCost: sp.providerCost,
    validity: sp.validity || '30 Days',
  };
}
