import { pb, pbDb as supabase, getActiveAdminPbToken } from './pocketbaseClient';

export type NaznetStaffRole =
  | 'super_admin'
  | 'branch_manager'
  | 'delivery_manager'
  | 'rider'
  | 'support_agent'
  | 'market_manager'
  | 'finance_officer'
  | 'inventory_manager'
  | 'verification_officer';

export type NaznetStaffStatus = 'Active' | 'Suspended';

export interface StaffProfile {
  id: string;
  name: string;
  phone: string;
  role: NaznetStaffRole;
  staffCode: string;
  branchId?: string;
  branchName?: string;
  branchCode?: string;
  state: string;
  photo: string;
  status: NaznetStaffStatus;
  walletBalance?: number;
  totalCommissionEarned?: number;
  totalReferrals?: number;
  totalVendorsInvited?: number;
  created: string;
}

export interface StaffLogEntry {
  id: string;
  staff: string;
  staffName: string;
  staffCode: string;
  role: string;
  action: string;
  details: string;
  created: string;
}

export interface ReferredVendorRecord {
  shopId: string;
  shopName: string;
  ownerName: string;
  phone: string;
  state: string;
  status: string;
  referredBy: string;
  referredByCode?: string;
  created: string;
}

export type StaffDashboardSection =
  | 'overview'
  | 'branch_management'
  | 'staff_management'
  | 'vendors'
  | 'orders_all'
  | 'users_all'
  | 'delivery_orders'
  | 'delivery_earnings'
  | 'delivery_prices'
  | 'naznet_withdraw'
  | 'finance_escrow'
  | 'support_chats'
  | 'rider_deliveries'
  | 'marketing_hub'
  | 'product_moderation'
  | 'verification_kyc'
  | 'my_referrals';

export interface StaffRoleDefinition {
  id: NaznetStaffRole;
  codePrefix: string;
  defaultCode: string;
  routePath: string;
  label: string;
  shortLabel: string;
  badgeClasses: string;
  summary: string;
  permissions: string[];
  restrictions: string[];
  allowedSections: StaffDashboardSection[];
  defaultSection: StaffDashboardSection;
}

export const NAZNET_STAFF_ROLES: StaffRoleDefinition[] = [
  {
    id: 'super_admin',
    codePrefix: 'ADM',
    defaultCode: 'NZN-ADM-1001',
    routePath: '/admin',
    label: 'Super Admin (NZN-ADM-1001)',
    shortLabel: 'Super Admin',
    badgeClasses: 'bg-purple-600/25 text-purple-200 border-purple-400/50',
    summary: 'Full unrestricted access to all Admin modules, settings, staff, delivery prices, and earnings.',
    permissions: [
      'Full access to all Admin modules & Widget Control',
      'Create, edit, deactivate & reset password for any staff',
      'Configure Staff Referral % & Delivery Charges',
      'Release/Refund Escrow & withdraw Naznet earnings',
    ],
    restrictions: [],
    allowedSections: [
      'overview',
      'branch_management',
      'staff_management',
      'vendors',
      'orders_all',
      'users_all',
      'delivery_orders',
      'delivery_earnings',
      'delivery_prices',
      'naznet_withdraw',
      'finance_escrow',
      'support_chats',
      'marketing_hub',
      'product_moderation',
      'verification_kyc',
      'my_referrals',
    ],
    defaultSection: 'overview',
  },
  {
    id: 'branch_manager',
    codePrefix: 'BRM',
    defaultCode: 'NZN-BRM-2001',
    routePath: '/staff/branch-manager',
    label: 'Branch Manager (NZN-BRM-2001)',
    shortLabel: 'Branch Manager',
    badgeClasses: 'bg-indigo-600/25 text-indigo-200 border-indigo-400/50',
    summary: 'Oversee branch shops, branch orders, branch riders, branch sales, and branch staff.',
    permissions: [
      'View branch shops, branch orders, riders, and branch sales',
      'Manage branch staff (except Super Admin)',
      'Track staff activity logs & vendor referrals',
    ],
    restrictions: [
      'Cannot manage or suspend Super Admin',
      'Cannot change delivery prices or withdraw Naznet main earnings',
    ],
    allowedSections: [
      'overview',
      'branch_management',
      'staff_management',
      'vendors',
      'orders_all',
      'delivery_orders',
      'users_all',
      'my_referrals',
    ],
    defaultSection: 'overview',
  },
  {
    id: 'delivery_manager',
    codePrefix: 'DLV-MGR',
    defaultCode: 'NZN-DLV-MGR-3001',
    routePath: '/staff/delivery-manager',
    label: 'Delivery Manager (NZN-DLV-MGR-3001)',
    shortLabel: 'Delivery Manager',
    badgeClasses: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50',
    summary: 'Manage all riders, assign delivery orders, track delivery stages, and view delivery earnings.',
    permissions: [
      'View all riders & active dispatch fleet',
      'Assign orders to Riders and monitor status',
      'Track deliveries: Pending -> On The Way -> Delivered',
      'View Naznet Delivery Earnings (read-only)',
    ],
    restrictions: ['Cannot claim shop funds', 'Cannot change delivery prices or withdraw Naznet earnings'],
    allowedSections: ['delivery_orders', 'delivery_earnings', 'my_referrals'],
    defaultSection: 'delivery_orders',
  },
  {
    id: 'rider',
    codePrefix: 'DLV',
    defaultCode: 'NZN-DLV-8812',
    routePath: '/staff/rider',
    label: 'Rider (NZN-DLV-8812)',
    shortLabel: 'Rider',
    badgeClasses: 'bg-amber-500/25 text-amber-200 border-amber-400/50',
    summary: 'View assigned deliveries, enter Customer Secret Key to mark Delivered, and track Rider Earnings + Wallet.',
    permissions: [
      'View assigned delivery orders & customer contact details',
      'Mark orders Delivered & verify Customer Secret Key',
      'View My Referral Earnings, Staff Wallet & submit withdrawals',
    ],
    restrictions: ['Cannot view other riders’ orders', 'Cannot access Admin settings'],
    allowedSections: ['rider_deliveries', 'my_referrals'],
    defaultSection: 'rider_deliveries',
  },
  {
    id: 'support_agent',
    codePrefix: 'SUP',
    defaultCode: 'NZN-SUP-4001',
    routePath: '/staff/support',
    label: 'Support Agent (NZN-SUP-4001)',
    shortLabel: 'Support Agent',
    badgeClasses: 'bg-sky-500/25 text-sky-200 border-sky-400/50',
    summary: 'Manage customer chat inbox, reply to tickets, resolve disputes, and escalate refunds to Finance.',
    permissions: [
      'Reply to live customer chat inbox',
      'Create, reply to & resolve support tickets',
      'Escalate verified refund requests to Finance',
    ],
    restrictions: ['Cannot change delivery prices or directly move platform funds'],
    allowedSections: ['support_chats', 'my_referrals'],
    defaultSection: 'support_chats',
  },
  {
    id: 'market_manager',
    codePrefix: 'MKT',
    defaultCode: 'NZN-MKT-5001',
    routePath: '/staff/market-manager',
    label: 'Market Manager (NZN-MKT-5001)',
    shortLabel: 'Market Manager',
    badgeClasses: 'bg-orange-500/25 text-orange-200 border-orange-400/50',
    summary: 'Manage all marketplace shops, approve/reject registrations, open/close shops, and run promos.',
    permissions: [
      'View complete shop directory & pending applications',
      'Approve, reject, or suspend merchant shops',
      'Open or close shops on Naznet Market & publish promos',
    ],
    restrictions: ['Cannot access Finance Escrow release or Naznet main withdrawals'],
    allowedSections: ['vendors', 'marketing_hub', 'my_referrals'],
    defaultSection: 'vendors',
  },
  {
    id: 'finance_officer',
    codePrefix: 'FIN',
    defaultCode: 'NZN-FIN-6001',
    routePath: '/staff/finance',
    label: 'Finance Officer (NZN-FIN-6001)',
    shortLabel: 'Finance Officer',
    badgeClasses: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50',
    summary: 'Release/Refund Escrow, approve/reject Staff & Vendor withdrawals, and view Transaction Charges reports.',
    permissions: [
      'Release & Refund Pending Escrow Orders',
      'Approve or Reject Staff & Vendor Withdrawal Requests',
      'Audit Transaction Charges & Staff Commission Payouts',
    ],
    restrictions: ['Cannot approve or suspend shops', 'Cannot withdraw Naznet main profit (Super Admin only)'],
    allowedSections: ['finance_escrow', 'delivery_earnings', 'my_referrals'],
    defaultSection: 'finance_escrow',
  },
  {
    id: 'inventory_manager',
    codePrefix: 'INV',
    defaultCode: 'NZN-INV-7001',
    routePath: '/staff/inventory',
    label: 'Inventory Manager (NZN-INV-7001)',
    shortLabel: 'Inventory Manager',
    badgeClasses: 'bg-violet-500/25 text-violet-200 border-violet-400/50',
    summary: 'Manage all marketplace products, monitor low stock, add stock quantities, and edit product prices.',
    permissions: [
      'View all marketplace products & low-stock alerts',
      'Add stock quantities & update product prices live',
      'Approve verified listings or remove prohibited items',
    ],
    restrictions: ['Cannot access Finance, Escrow, or Naznet earnings'],
    allowedSections: ['product_moderation', 'my_referrals'],
    defaultSection: 'product_moderation',
  },
  {
    id: 'verification_officer',
    codePrefix: 'VER',
    defaultCode: 'NZN-VER-8001',
    routePath: '/staff/verification',
    label: 'Verification Officer (NZN-VER-8001)',
    shortLabel: 'Verification Officer',
    badgeClasses: 'bg-teal-500/25 text-teal-200 border-teal-400/50',
    summary: 'Review pending CAC / NIN verification submissions and approve or reject with documented reason.',
    permissions: [
      'Inspect pending CAC certificates & NIN/KYC documents',
      'Approve verified merchants with Verified badge',
      'Reject invalid submissions with documented reason',
    ],
    restrictions: ['Cannot access Finance, Escrow, or Delivery pricing'],
    allowedSections: ['verification_kyc', 'my_referrals'],
    defaultSection: 'verification_kyc',
  },
];

export const STAFF_AUTH_UPDATED_EVENT = 'naznet_staff_auth_updated';

export function normalizeStaffRole(rawRole?: string | null): NaznetStaffRole {
  const r = String(rawRole || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (r === 'super_admin' || r === 'superadmin') return 'super_admin';
  if (r === 'branch_manager' || r === 'admin_manager' || r === 'manager' || r === 'admin') {
    return 'branch_manager';
  }
  if (r === 'delivery_manager') return 'delivery_manager';
  if (r === 'rider' || r === 'delivery_rider') return 'rider';
  if (r === 'support_agent' || r === 'customer_support' || r === 'support') return 'support_agent';
  if (r === 'market_manager' || r === 'vendor_manager' || r === 'marketing') return 'market_manager';
  if (r === 'finance_officer' || r === 'finance') return 'finance_officer';
  if (r === 'inventory_manager' || r === 'inventory' || r === 'product_moderator') {
    return 'inventory_manager';
  }
  if (r === 'verification_officer' || r === 'verification') return 'verification_officer';
  return 'support_agent';
}

export function getStaffRoleDefinition(role?: string | null): StaffRoleDefinition {
  const norm = normalizeStaffRole(role);
  return NAZNET_STAFF_ROLES.find((r) => r.id === norm) || NAZNET_STAFF_ROLES[4];
}

export function getStaffRoleRoute(role?: string | null): string {
  return getStaffRoleDefinition(role).routePath;
}

export function getStaffRoleFromPath(pathname: string): NaznetStaffRole | null {
  const clean = String(pathname || '').trim().toLowerCase().replace(/\/+$/, '');
  if (clean === '/staff/branch-manager') return 'branch_manager';
  if (clean === '/staff/delivery-manager') return 'delivery_manager';
  if (clean === '/staff/rider') return 'rider';
  if (clean === '/staff/support') return 'support_agent';
  if (clean === '/staff/market-manager') return 'market_manager';
  if (clean === '/staff/finance') return 'finance_officer';
  if (clean === '/staff/inventory') return 'inventory_manager';
  if (clean === '/staff/verification') return 'verification_officer';
  return null;
}

export function canStaffAccessSection(
  role: string | null | undefined,
  section: StaffDashboardSection
): boolean {
  const def = getStaffRoleDefinition(role);
  return def.allowedSections.includes(section);
}

export function isSuperAdminRole(role?: string | null): boolean {
  return normalizeStaffRole(role) === 'super_admin';
}

export function canStaffChangeDeliveryPrices(role?: string | null): boolean {
  return isSuperAdminRole(role);
}

export function canStaffWithdrawNaznetEarnings(role?: string | null): boolean {
  return isSuperAdminRole(role);
}

export function canManageTargetStaff(
  callerRole: string | null | undefined,
  targetRole: string | null | undefined
): boolean {
  const caller = normalizeStaffRole(callerRole);
  const target = normalizeStaffRole(targetRole);
  if (caller === 'super_admin') return true;
  if (caller === 'branch_manager') return target !== 'super_admin';
  return false;
}

// =========================================================================
// IN-MEMORY STAFF SESSION (Bearer Token strictly kept in JS/React memory)
// =========================================================================
interface ActiveStaffMemorySession {
  token: string;
  staff: StaffProfile;
}

let activeStaffMemorySession: ActiveStaffMemorySession | null = null;

export function setActiveStaffSession(token: string, staff: StaffProfile): void {
  activeStaffMemorySession = {
    token,
    staff: {
      ...staff,
      role: normalizeStaffRole(staff.role),
    },
  };
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(STAFF_AUTH_UPDATED_EVENT, { detail: activeStaffMemorySession.staff })
    );
  }
}

export function getActiveStaffSession(): StaffProfile | null {
  return activeStaffMemorySession?.staff || null;
}

export function getActiveStaffBearerToken(): string {
  if (activeStaffMemorySession?.token) return activeStaffMemorySession.token;
  try {
    const adminPbToken = getActiveAdminPbToken();
    if (adminPbToken) {
      return adminPbToken;
    }
  } catch {
    // ignore
  }
  try {
    if (pb.authStore.isValid && pb.authStore.token) {
      return pb.authStore.token;
    }
  } catch {
    // ignore
  }
  return '';
}

export function clearActiveStaffSession(): void {
  activeStaffMemorySession = null;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(STAFF_AUTH_UPDATED_EVENT, { detail: null }));
  }
}

export function buildStaffAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extra,
  };
  const token = getActiveStaffBearerToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    const adminPbToken = getActiveAdminPbToken();
    if (adminPbToken) {
      headers['X-PB-Admin-Token'] = adminPbToken;
    }
  } catch {
    // ignore
  }
  return headers;
}

const buildAuthHeaders = buildStaffAuthHeaders;

// =========================================================================
// SERVER API CALLS (/api/staff/*)
// =========================================================================
export async function checkStaffBootstrapStatus(): Promise<{
  hasSuperAdmin: boolean;
  staffCount: number;
}> {
  try {
    const res = await fetch('/api/staff/bootstrap-status', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { hasSuperAdmin: true, staffCount: 0 };
    return (await res.json()) as { hasSuperAdmin: boolean; staffCount: number };
  } catch {
    return { hasSuperAdmin: true, staffCount: 0 };
  }
}

export async function bootstrapSuperAdminAccount(input: {
  name: string;
  phone: string;
  password: string;
  state?: string;
}): Promise<{ success: boolean; staff?: StaffProfile; error?: string }> {
  try {
    const res = await fetch('/api/staff/bootstrap-super-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok || !data?.token || !data?.staff) {
      return { success: false, error: data?.message || 'Failed to set up Super Admin.' };
    }
    setActiveStaffSession(String(data.token), data.staff as StaffProfile);
    return { success: true, staff: data.staff as StaffProfile };
  } catch {
    return { success: false, error: 'Network error while creating Super Admin.' };
  }
}

export async function loginStaffWithCredentials(
  identifier: string,
  password: string
): Promise<{ success: boolean; staff?: StaffProfile; suspended?: boolean; error?: string }> {
  try {
    const res = await fetch('/api/staff/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identifier: identifier.trim(), password }),
    });
    const data = await res.json();
    if (!res.ok || !data?.token || !data?.staff) {
      return {
        success: false,
        suspended: Boolean(data?.suspended),
        error: data?.message || 'Invalid Phone / Staff Code or Password.',
      };
    }
    setActiveStaffSession(String(data.token), data.staff as StaffProfile);
    return { success: true, staff: activeStaffMemorySession!.staff };
  } catch {
    return { success: false, error: 'Unable to reach staff authentication server.' };
  }
}

export async function verifyActiveStaffSession(): Promise<{
  valid: boolean;
  staff?: StaffProfile;
  suspended?: boolean;
}> {
  if (!activeStaffMemorySession?.token) return { valid: false };
  try {
    const res = await fetch('/api/staff/me', {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${activeStaffMemorySession.token}`,
      },
    });
    const data = await res.json();
    if (!res.ok || !data?.staff) {
      clearActiveStaffSession();
      return { valid: false, suspended: Boolean(data?.suspended) };
    }
    activeStaffMemorySession = {
      token: activeStaffMemorySession.token,
      staff: { ...(data.staff as StaffProfile), role: normalizeStaffRole(data.staff.role) },
    };
    return { valid: true, staff: activeStaffMemorySession.staff };
  } catch {
    return { valid: true, staff: activeStaffMemorySession.staff };
  }
}

export async function fetchStaffListFromServer(): Promise<{
  success: boolean;
  items: StaffProfile[];
  requiresAuth?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/staff/list', {
      method: 'GET',
      headers: buildAuthHeaders(),
    });
    const data = await res.json();
    if (res.status === 401) {
      return { success: false, items: [], requiresAuth: true, error: data?.message };
    }
    if (!res.ok) {
      return { success: false, items: [], error: data?.message || 'Could not load staff list.' };
    }
    const items: StaffProfile[] = Array.isArray(data?.items)
      ? data.items.map((s: any) => ({
          ...s,
          role: normalizeStaffRole(s.role),
          status: s.status === 'Suspended' ? 'Suspended' : 'Active',
        }))
      : [];
    return { success: true, items };
  } catch {
    return { success: false, items: [], error: 'Network error loading staff list.' };
  }
}

export async function createStaffMemberOnServer(input: {
  branchId: string;
  name: string;
  phone: string;
  password: string;
  role: NaznetStaffRole;
  state: string;
  photo?: string;
  staffCode?: string;
}): Promise<{ success: boolean; staff?: StaffProfile; error?: string }> {
  try {
    const res = await fetch('/api/staff/create', {
      method: 'POST',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok || !data?.staff) {
      return { success: false, error: data?.message || 'Failed to create staff member.' };
    }
    return {
      success: true,
      staff: {
        ...(data.staff as StaffProfile),
        role: normalizeStaffRole(data.staff.role),
      },
    };
  } catch {
    return { success: false, error: 'Network error creating staff member.' };
  }
}

export async function seedNineStaffRolesOnServer(initialPassword: string): Promise<{
  success: boolean;
  createdCount?: number;
  items?: StaffProfile[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/staff/seed-9-roles', {
      method: 'POST',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ initialPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to seed 9 staff roles.' };
    }
    const items: StaffProfile[] = Array.isArray(data?.items)
      ? data.items.map((s: any) => ({
          ...s,
          role: normalizeStaffRole(s.role),
          status: s.status === 'Suspended' ? 'Suspended' : 'Active',
        }))
      : [];
    return { success: true, createdCount: Number(data?.createdCount || 0), items };
  } catch {
    return { success: false, error: 'Network error seeding 9 staff roles.' };
  }
}

export async function editStaffMemberOnServer(
  staffId: string,
  updates: {
    name?: string;
    phone?: string;
    role?: NaznetStaffRole;
    state?: string;
    branchId?: string;
  }
): Promise<{ success: boolean; staff?: StaffProfile; error?: string }> {
  try {
    const res = await fetch(`/api/staff/${encodeURIComponent(staffId)}`, {
      method: 'PATCH',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(updates),
    });
    const data = await res.json();
    if (!res.ok || !data?.staff) {
      return { success: false, error: data?.message || 'Failed to update staff member.' };
    }
    return {
      success: true,
      staff: { ...(data.staff as StaffProfile), role: normalizeStaffRole(data.staff.role) },
    };
  } catch {
    return { success: false, error: 'Network error updating staff member.' };
  }
}

export async function resetStaffPasswordOnServer(
  staffId: string,
  newPassword: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const res = await fetch(`/api/staff/${encodeURIComponent(staffId)}/reset-password`, {
      method: 'POST',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to reset password.' };
    }
    return { success: true, message: data?.message || 'Password updated.' };
  } catch {
    return { success: false, error: 'Network error resetting staff password.' };
  }
}

export async function updateStaffStatusOnServer(
  staffId: string,
  status: NaznetStaffStatus
): Promise<{ success: boolean; staff?: StaffProfile; error?: string }> {
  try {
    const res = await fetch(`/api/staff/${encodeURIComponent(staffId)}/status`, {
      method: 'PATCH',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to update staff status.' };
    }
    return { success: true, staff: data.staff as StaffProfile };
  } catch {
    return { success: false, error: 'Network error updating staff status.' };
  }
}

export async function deleteStaffMemberOnServer(
  staffId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/staff/${encodeURIComponent(staffId)}`, {
      method: 'DELETE',
      headers: buildAuthHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      return { success: false, error: data?.message || 'Failed to delete staff member.' };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'Network error deleting staff member.' };
  }
}

export async function fetchStaffLogsFromServer(): Promise<StaffLogEntry[]> {
  try {
    const res = await fetch('/api/staff/logs', { headers: buildAuthHeaders() });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? (data.items as StaffLogEntry[]) : [];
  } catch {
    return [];
  }
}

export async function recordStaffActionLog(action: string, details?: string): Promise<void> {
  try {
    await fetch('/api/staff/log', {
      method: 'POST',
      headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action, details: details || '' }),
    });
  } catch {
    // non-fatal
  }
}

export async function lookupStaffByReferralCode(code: string): Promise<{
  found: boolean;
  staff?: { id: string; name: string; staffCode: string; role: string; roleLabel?: string };
  error?: string;
}> {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return { found: false };
  try {
    const res = await fetch(`/api/staff/referral/${encodeURIComponent(clean)}`, {
      headers: { Accept: 'application/json' },
    });
    const data = await res.json();
    if (!res.ok || !data?.found) {
      return {
        found: false,
        error: data?.message || 'Invalid Staff Code, please check or leave empty.',
      };
    }
    return { found: true, staff: data.staff };
  } catch {
    return { found: false, error: 'Could not verify Staff Code right now.' };
  }
}

// =========================================================================
// STAFF REFERRAL TRACKING ("Vendors You Brought")
// =========================================================================
const STAFF_REFERRAL_SUPPLEMENT_KEY = 'naznet_staff_vendor_referrals_v1';

export function saveVendorStaffReferralSupplement(record: ReferredVendorRecord): void {
  try {
    const raw = localStorage.getItem(STAFF_REFERRAL_SUPPLEMENT_KEY);
    const list: ReferredVendorRecord[] = raw ? JSON.parse(raw) : [];
    const next = [record, ...list.filter((r) => String(r.shopId) !== String(record.shopId))];
    localStorage.setItem(STAFF_REFERRAL_SUPPLEMENT_KEY, JSON.stringify(next.slice(0, 500)));
  } catch {
    // ignore storage errors
  }
}

function readVendorStaffReferralSupplement(): ReferredVendorRecord[] {
  try {
    const raw = localStorage.getItem(STAFF_REFERRAL_SUPPLEMENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function fetchAllReferredVendors(): Promise<ReferredVendorRecord[]> {
  const map = new Map<string, ReferredVendorRecord>();

  for (const r of readVendorStaffReferralSupplement()) {
    if (r.shopId && (r.referredBy || r.referredByCode)) {
      map.set(String(r.shopId), r);
    }
  }

  try {
    const { data } = await supabase
      .from('shops')
      .select(
        'id, name, owner_name, phone, state, status, referredByStaffId, referredByStaffCode, referredBy, referred_by, referredByCode, created'
      )
      .order('created', { ascending: false })
      .limit(300);

    if (Array.isArray(data)) {
      for (const row of data as any[]) {
        const refId = String(
          row.referredByStaffId || row.referredBy || row.referred_by || ''
        ).trim();
        const refCode = String(
          row.referredByStaffCode || row.referredByCode || row.referred_by_code || ''
        )
          .trim()
          .toUpperCase();
        if (!refId && !refCode) continue;
        map.set(String(row.id), {
          shopId: String(row.id),
          shopName: String(row.name || 'Merchant Shop'),
          ownerName: String(row.owner_name || 'Vendor'),
          phone: String(row.phone || ''),
          state: String(row.state || ''),
          status: String(row.status || 'pending'),
          referredBy: refId,
          referredByCode: refCode,
          created: String(row.created || row.created_at || new Date().toISOString()),
        });
      }
    }
  } catch {
    // ignore
  }

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()
  );
}

export function filterVendorsForStaff(
  allReferred: ReferredVendorRecord[],
  staffId: string,
  staffCode?: string
): ReferredVendorRecord[] {
  const cleanId = String(staffId || '').trim();
  const cleanCode = String(staffCode || '').trim().toUpperCase();
  return allReferred.filter(
    (v) =>
      (cleanId && v.referredBy === cleanId) ||
      (cleanCode && v.referredByCode && v.referredByCode.toUpperCase() === cleanCode) ||
      (cleanCode && v.referredBy.toUpperCase() === cleanCode)
  );
}

// =========================================================================
// DELIVERY ASSIGNMENT, REFUND ESCALATIONS & MARKETING CAMPAIGNS
// =========================================================================
export interface RiderOrderAssignment {
  orderId: string;
  riderId: string;
  riderName: string;
  riderCode: string;
  deliveryStage: 'Pending' | 'On The Way' | 'Delivered';
  assignedAt: string;
  deliveredAt?: string;
}

const RIDER_ASSIGNMENTS_KEY = 'naznet_rider_order_assignments_v1';

export function getRiderOrderAssignments(): Record<string, RiderOrderAssignment> {
  try {
    const raw = localStorage.getItem(RIDER_ASSIGNMENTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveRiderOrderAssignment(assignment: RiderOrderAssignment): void {
  try {
    const all = getRiderOrderAssignments();
    all[assignment.orderId] = assignment;
    localStorage.setItem(RIDER_ASSIGNMENTS_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('naznet_rider_assignments_updated'));
  } catch {
    // ignore
  }
}

export interface RefundEscalation {
  id: string;
  orderId: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  reason: string;
  escalatedBy: string;
  escalatedByCode: string;
  status: 'pending_finance' | 'approved' | 'rejected';
  createdAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

const REFUND_ESCALATIONS_KEY = 'naznet_support_refund_escalations_v1';

export function getRefundEscalations(): RefundEscalation[] {
  try {
    const raw = localStorage.getItem(REFUND_ESCALATIONS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveRefundEscalations(items: RefundEscalation[]): void {
  try {
    localStorage.setItem(REFUND_ESCALATIONS_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('naznet_refund_escalations_updated'));
  } catch {
    // ignore
  }
}

export interface MarketingCampaignItem {
  id: string;
  type: 'banner' | 'promo' | 'notification';
  title: string;
  message: string;
  promoCode?: string;
  discountText?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

const MARKETING_CAMPAIGNS_KEY = 'naznet_marketing_campaigns_v1';

export function getMarketingCampaigns(): MarketingCampaignItem[] {
  try {
    const raw = localStorage.getItem(MARKETING_CAMPAIGNS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveMarketingCampaigns(items: MarketingCampaignItem[]): void {
  try {
    localStorage.setItem(MARKETING_CAMPAIGNS_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent('naznet_marketing_campaigns_updated'));
  } catch {
    // ignore
  }
}
