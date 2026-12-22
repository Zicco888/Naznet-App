import { buildStaffAuthHeaders, StaffProfile, normalizeStaffRole } from './staffManagement';

export type BranchStatus = 'Active' | 'Closed';

export interface NaznetBranch {
  id: string;
  branchName: string;
  branchCode: string;
  state: string;
  city: string;
  address: string;
  phone: string;
  managerId: string;
  managerName: string;
  status: BranchStatus;
  created: string;
}

export interface PublicBranchSummary {
  id: string;
  branchName: string;
  branchCode: string;
  state: string;
  city: string;
  status: BranchStatus;
}

export const NIGERIA_STATE_BRANCH_CODES: Record<string, string> = {
  'fct abuja': 'ABJ',
  abuja: 'ABJ',
  fct: 'ABJ',
  kaduna: 'KD',
  kano: 'KN',
  lagos: 'LAG',
  katsina: 'KT',
  plateau: 'PL',
  jos: 'PL',
  rivers: 'PH',
  oyo: 'IB',
  ogun: 'OG',
  borno: 'BN',
  bauchi: 'BC',
  sokoto: 'SK',
  zamfara: 'ZM',
  kebbi: 'KB',
  jigawa: 'JG',
  yobe: 'YB',
  adamawa: 'AD',
  taraba: 'TR',
  gombe: 'GM',
  niger: 'NG',
  nasarawa: 'NS',
  benue: 'BE',
  kogi: 'KG',
  kwara: 'KW',
  enugu: 'EN',
  anambra: 'AN',
  imo: 'IM',
  abia: 'AB',
  ebonyi: 'EB',
  delta: 'DT',
  edo: 'ED',
  'akwa ibom': 'AK',
  'cross river': 'CR',
  bayelsa: 'BY',
  ondo: 'OD',
  osun: 'OS',
  ekiti: 'EK',
};

export function getStateBranchCode(state: string): string {
  const clean = String(state || '').trim().toLowerCase();
  if (NIGERIA_STATE_BRANCH_CODES[clean]) return NIGERIA_STATE_BRANCH_CODES[clean];
  for (const [k, v] of Object.entries(NIGERIA_STATE_BRANCH_CODES)) {
    if (clean.includes(k)) return v;
  }
  const letters = clean.replace(/[^a-z]/g, '').toUpperCase();
  return letters.slice(0, 3) || 'HQ';
}

export function previewNextBranchCode(state: string, existingBranches: NaznetBranch[]): string {
  const stCode = getStateBranchCode(state);
  const existing = new Set(existingBranches.map((b) => b.branchCode.toUpperCase()));
  for (let i = 1; i <= 999; i++) {
    const code = `BR-${stCode}-${String(i).padStart(3, '0')}`;
    if (!existing.has(code)) return code;
  }
  return `BR-${stCode}-001`;
}

export function normalizeStateKey(raw?: string | null): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'abuja' || s === 'fct' || s === 'fct abuja' || s.includes('abuja')) return 'fct abuja';
  return s.replace(/\s+state$/i, '').trim();
}

// Geopolitical proximity groups so vendors in states without a local branch auto-link to the nearest regional office
const STATE_REGION_MAP: Record<string, 'NW' | 'NE' | 'NC' | 'SW' | 'SE' | 'SS'> = {
  kaduna: 'NW',
  kano: 'NW',
  katsina: 'NW',
  kebbi: 'NW',
  sokoto: 'NW',
  zamfara: 'NW',
  jigawa: 'NW',
  borno: 'NE',
  yobe: 'NE',
  bauchi: 'NE',
  gombe: 'NE',
  adamawa: 'NE',
  taraba: 'NE',
  'fct abuja': 'NC',
  niger: 'NC',
  nasarawa: 'NC',
  plateau: 'NC',
  benue: 'NC',
  kogi: 'NC',
  kwara: 'NC',
  lagos: 'SW',
  ogun: 'SW',
  oyo: 'SW',
  osun: 'SW',
  ondo: 'SW',
  ekiti: 'SW',
  enugu: 'SE',
  anambra: 'SE',
  imo: 'SE',
  abia: 'SE',
  ebonyi: 'SE',
  rivers: 'SS',
  delta: 'SS',
  edo: 'SS',
  'akwa ibom': 'SS',
  'cross river': 'SS',
  bayelsa: 'SS',
};

const REGION_FALLBACK_ORDER: Record<string, string[]> = {
  NW: ['kaduna', 'kano', 'fct abuja', 'lagos'],
  NE: ['kano', 'kaduna', 'fct abuja', 'lagos'],
  NC: ['fct abuja', 'kaduna', 'kano', 'lagos'],
  SW: ['lagos', 'fct abuja', 'kaduna', 'kano'],
  SE: ['fct abuja', 'lagos', 'kaduna', 'kano'],
  SS: ['lagos', 'fct abuja', 'kaduna', 'kano'],
};

export function findNearestBranchForState(
  vendorState: string,
  branches: Array<PublicBranchSummary | NaznetBranch>
): PublicBranchSummary | null {
  const activeBranches = branches.filter((b) => b.status === 'Active');
  if (activeBranches.length === 0) return null;

  const targetKey = normalizeStateKey(vendorState);
  // 1. Exact state match
  const exact = activeBranches.find((b) => normalizeStateKey(b.state) === targetKey);
  if (exact) return exact;

  // 2. Nearest regional match
  const region = STATE_REGION_MAP[targetKey] || 'NC';
  const sameRegionBranch = activeBranches.find(
    (b) => STATE_REGION_MAP[normalizeStateKey(b.state)] === region
  );
  if (sameRegionBranch) return sameRegionBranch;

  // 3. Preferred hub fallback order for region
  const order = REGION_FALLBACK_ORDER[region] || ['fct abuja', 'kaduna', 'kano', 'lagos'];
  for (const preferredState of order) {
    const found = activeBranches.find((b) => normalizeStateKey(b.state) === preferredState);
    if (found) return found;
  }

  // 4. Default to Head Office or first active branch
  return (
    activeBranches.find((b) => b.branchName.toLowerCase().includes('head office')) ||
    activeBranches[0]
  );
}

export function doesRecordMatchBranch(
  record: {
    branchId?: string | null;
    branchName?: string | null;
    vendorBranch?: string | null;
    vendorBranchId?: string | null;
    vendorBranchName?: string | null;
    state?: string | null;
    customer_state?: string | null;
    delivery_location?: string | null;
    delivery_address?: string | null;
    shipping_address?: string | null;
    market?: string | null;
    market_name?: string | null;
    location?: string | null;
  },
  branch: Pick<NaznetBranch, 'id' | 'branchName' | 'branchCode' | 'state'> | null
): boolean {
  if (!branch) return true;
  const recBranchId = String(record.branchId || record.vendorBranchId || '').trim();
  if (recBranchId && recBranchId === branch.id) return true;

  const recBranchName = String(
    record.branchName || record.vendorBranchName || record.vendorBranch || ''
  )
    .trim()
    .toLowerCase();
  if (
    recBranchName &&
    (recBranchName === branch.branchName.toLowerCase() ||
      recBranchName === branch.branchCode.toLowerCase())
  ) {
    return true;
  }

  const branchStateKey = normalizeStateKey(branch.state);
  if (!branchStateKey) return false;

  const stateCandidates = [
    record.state,
    record.customer_state,
    record.delivery_location,
    record.delivery_address,
    record.shipping_address,
    record.market,
    record.market_name,
    record.location,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  const shortToken = branchStateKey === 'fct abuja' ? 'abuja' : branchStateKey;
  return stateCandidates.some(
    (text) => normalizeStateKey(text) === branchStateKey || text.includes(shortToken)
  );
}

// =========================================================================
// VENDOR-BRANCH LOCAL SUPPLEMENT (Immediate UI sync alongside PocketBase)
// =========================================================================
const VENDOR_BRANCH_SUPPLEMENT_KEY = 'naznet_vendor_branch_links_v1';

export interface VendorBranchSupplement {
  shopId: string;
  shopName: string;
  state: string;
  vendorBranch: string;
  vendorBranchId: string;
  vendorBranchName: string;
  branchCode: string;
  created: string;
}

export function saveVendorBranchSupplement(entry: VendorBranchSupplement): void {
  try {
    const raw = localStorage.getItem(VENDOR_BRANCH_SUPPLEMENT_KEY);
    const list: VendorBranchSupplement[] = raw ? JSON.parse(raw) : [];
    const next = [entry, ...list.filter((e) => e.shopId !== entry.shopId)];
    localStorage.setItem(VENDOR_BRANCH_SUPPLEMENT_KEY, JSON.stringify(next.slice(0, 600)));
  } catch {
    // ignore storage errors
  }
}

export function getVendorBranchSupplements(): VendorBranchSupplement[] {
  try {
    const raw = localStorage.getItem(VENDOR_BRANCH_SUPPLEMENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// =========================================================================
// SERVER API CALLS (/api/branches/* & /api/staff/:id/transfer)
// =========================================================================

export async function fetchPublicActiveBranches(): Promise<PublicBranchSummary[]> {
  try {
    const res = await fetch('/api/branches/public', { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? (data.items as PublicBranchSummary[]) : [];
  } catch {
    return [];
  }
}

export async function fetchBranchesFromServer(): Promise<{
  success: boolean;
  items: NaznetBranch[];
  requiresAuth?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/branches/list', {
      method: 'GET',
      headers: buildStaffAuthHeaders(),
    });
    const data = await res.json();
    if (res.status === 401) {
      return { success: false, items: [], requiresAuth: true, error: data?.message };
    }
    if (!res.ok) {
      return { success: false, items: [], error: data?.message || 'Could not load branches.' };
    }
    return {
      success: true,
      items: Array.isArray(data?.items) ? (data.items as NaznetBranch[]) : [],
    };
  } catch {
    return { success: false, items: [], error: 'Network error loading branches.' };
  }
}

export async function seedDefaultBranchesOnServer(): Promise<{
  success: boolean;
  createdCount?: number;
  items?: NaznetBranch[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/branches/seed-defaults', {
      method: 'POST',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to add starter branches.' };
    }
    return {
      success: true,
      createdCount: Number(data?.createdCount || 0),
      items: Array.isArray(data?.items) ? (data.items as NaznetBranch[]) : [],
    };
  } catch {
    return { success: false, error: 'Network error creating starter branches.' };
  }
}

export async function createBranchOnServer(input: {
  branchName: string;
  state: string;
  city: string;
  address: string;
  phone: string;
  status: BranchStatus;
  managerId?: string;
  managerName?: string;
  newManager?: {
    name: string;
    phone: string;
    password: string;
  };
}): Promise<{
  success: boolean;
  branch?: NaznetBranch;
  createdManagerStaff?: StaffProfile | null;
  error?: string;
}> {
  try {
    const res = await fetch('/api/branches/create', {
      method: 'POST',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok || !data?.branch) {
      return { success: false, error: data?.message || 'Could not create branch.' };
    }
    return {
      success: true,
      branch: data.branch as NaznetBranch,
      createdManagerStaff: data.createdManagerStaff
        ? {
            ...(data.createdManagerStaff as StaffProfile),
            role: normalizeStaffRole(data.createdManagerStaff.role),
          }
        : null,
    };
  } catch {
    return { success: false, error: 'Network error creating branch.' };
  }
}

export async function updateBranchOnServer(
  branchId: string,
  patch: Partial<{
    branchName: string;
    city: string;
    address: string;
    phone: string;
    managerId: string;
    managerName: string;
    status: BranchStatus;
  }>
): Promise<{ success: boolean; branch?: NaznetBranch; error?: string }> {
  try {
    const res = await fetch(`/api/branches/${encodeURIComponent(branchId)}`, {
      method: 'PATCH',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok || !data?.branch) {
      return { success: false, error: data?.message || 'Failed to update branch.' };
    }
    return { success: true, branch: data.branch as NaznetBranch };
  } catch {
    return { success: false, error: 'Network error updating branch.' };
  }
}

export async function transferStaffBranchOnServer(
  staffId: string,
  targetBranchId: string
): Promise<{ success: boolean; staff?: StaffProfile; error?: string }> {
  try {
    const res = await fetch(`/api/staff/${encodeURIComponent(staffId)}/transfer`, {
      method: 'PATCH',
      headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ branchId: targetBranchId }),
    });
    const data = await res.json();
    if (!res.ok || !data?.staff) {
      return { success: false, error: data?.message || 'Failed to transfer staff.' };
    }
    return {
      success: true,
      staff: {
        ...(data.staff as StaffProfile),
        role: normalizeStaffRole(data.staff.role),
      },
    };
  } catch {
    return { success: false, error: 'Network error transferring staff.' };
  }
}
