import type {
  EasyBuyStaffMember,
  EasyBuyStaffRole,
  EasyBuyActivityLog,
  EasyBuyStaffTask,
  EasyBuyCashCollection,
  EasyBuySalaryPayment,
  EasyBuyExpense,
  EasyBuySupportTicket,
  EasyBuyFaqItem,
  EasyBuyDeliveryRecord,
  EasyBuyStockMovement,
  EasyBuyAgentCustomer,
  EasyBuyBlacklistRequest,
  EasyBuyCollectionNote,
  EasyBuyDailyReport,
  EasyBuyUnionAddMemberRequest,
  EasyBuyCompanyWalletSummary,
  EasyBuyImpersonationMeta,
} from './easyBuyStaffTypes';
import type {
  EasyBuyProduct,
  EasyBuyApplication,
  EasyBuyLoan,
  EasyBuyUnion,
  EasyBuySettings,
  EasyBuyLeaderDashboardResponse,
} from '../utils/easyBuyStorage';
import { buildStaffAuthHeaders } from './staffManagement';

// Strictly in-memory session storage (never written to localStorage or sessionStorage)
let activeEasyBuyStaffToken: string | null = null;
let activeEasyBuyStaffProfile: EasyBuyStaffMember | null = null;
let activeEasyBuyImpersonation: EasyBuyImpersonationMeta | null = null;
let previousEasyBuySessionBeforeImpersonation: {
  token: string;
  staff: EasyBuyStaffMember;
} | null = null;

export const EASYBUY_STAFF_SESSION_EVENT = 'naznet_easybuy_staff_session_changed';

function notifySessionListeners() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EASYBUY_STAFF_SESSION_EVENT));
  }
}

export function getActiveEasyBuyStaffSession(): {
  token: string;
  staff: EasyBuyStaffMember;
  impersonation: EasyBuyImpersonationMeta | null;
} | null {
  if (!activeEasyBuyStaffToken || !activeEasyBuyStaffProfile) return null;
  return {
    token: activeEasyBuyStaffToken,
    staff: activeEasyBuyStaffProfile,
    impersonation: activeEasyBuyImpersonation,
  };
}

export function setActiveEasyBuyStaffSession(
  token: string | null,
  staff: EasyBuyStaffMember | null,
  impersonation: EasyBuyImpersonationMeta | null = null
): void {
  activeEasyBuyStaffToken = token;
  activeEasyBuyStaffProfile = staff;
  activeEasyBuyImpersonation = impersonation;
  if (!impersonation) {
    previousEasyBuySessionBeforeImpersonation = null;
  }
  notifySessionListeners();
}

export function clearEasyBuyStaffSession(): void {
  activeEasyBuyStaffToken = null;
  activeEasyBuyStaffProfile = null;
  activeEasyBuyImpersonation = null;
  previousEasyBuySessionBeforeImpersonation = null;
  notifySessionListeners();
}

export function restoreAdminFromDemoImpersonation(): void {
  if (previousEasyBuySessionBeforeImpersonation) {
    activeEasyBuyStaffToken = previousEasyBuySessionBeforeImpersonation.token;
    activeEasyBuyStaffProfile = previousEasyBuySessionBeforeImpersonation.staff;
    previousEasyBuySessionBeforeImpersonation = null;
    activeEasyBuyImpersonation = null;
  } else {
    activeEasyBuyStaffToken = null;
    activeEasyBuyStaffProfile = null;
    activeEasyBuyImpersonation = null;
  }
  notifySessionListeners();
}

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (activeEasyBuyStaffToken) {
    headers.Authorization = `Bearer ${activeEasyBuyStaffToken}`;
  }
  return headers;
}

export interface EasyBuyBootstrapRosterItem {
  staffCode: string;
  name: string;
  email: string;
  role: EasyBuyStaffRole;
  roleTitle: string;
  route: string;
  status: 'active' | 'suspended';
}

export interface EasyBuyWorkspaceResponse {
  success: boolean;
  me: EasyBuyStaffMember;
  settings: EasyBuySettings;
  kpis: {
    totalLoans: number;
    activeLoans: number;
    completedLoans: number;
    totalCollected: number;
    totalOverdueCount: number;
    totalOverdueAmount: number;
    totalPendingApps: number;
    totalProducts: number;
    lowStockProducts: number;
    totalUnions: number;
    pendingUnions: number;
    totalStaff: number;
    totalStaffOnline: number;
    pendingDeliveries: number;
    openTickets: number;
  };
  staffList: EasyBuyStaffMember[];
  companyWallet: EasyBuyCompanyWalletSummary | null;
  applications: (EasyBuyApplication & {
    liveMainBalance?: number;
    liveUserStars?: number;
    liveMaxLimit?: number;
    liveUsedLimit?: number;
    liveRemainingLimit?: number;
  })[];
  orders: EasyBuyLoan[];
  unions: EasyBuyUnion[];
  products: EasyBuyProduct[];
  tasks: EasyBuyStaffTask[];
  activityLogs: EasyBuyActivityLog[];
  dailyReports: EasyBuyDailyReport[];
  cashCollections: EasyBuyCashCollection[];
  salaryPayments: EasyBuySalaryPayment[];
  expenses: EasyBuyExpense[];
  tickets: EasyBuySupportTicket[];
  faqs: EasyBuyFaqItem[];
  deliveries: EasyBuyDeliveryRecord[];
  stockMovements: EasyBuyStockMovement[];
  agentCustomers: EasyBuyAgentCustomer[];
  blacklistRequests: EasyBuyBlacklistRequest[];
  blacklistedUserIds: string[];
  collectionNotes: EasyBuyCollectionNote[];
  unionMemberRequests: EasyBuyUnionAddMemberRequest[];
  message?: string;
}

export async function fetchEasyBuyBootstrapStatus(): Promise<{
  success: boolean;
  needsBootstrap: boolean;
  roster: EasyBuyBootstrapRosterItem[];
}> {
  try {
    const res = await fetch('/api/easybuy/staff/bootstrap-status', {
      headers: { Accept: 'application/json' },
    });
    const data = await res.json();
    return {
      success: Boolean(data?.success),
      needsBootstrap: Boolean(data?.needsBootstrap),
      roster: Array.isArray(data?.roster) ? data.roster : [],
    };
  } catch {
    return { success: false, needsBootstrap: false, roster: [] };
  }
}

export async function claimEasyBuyPortalBootstrap(password: string): Promise<{
  success: boolean;
  staff?: EasyBuyStaffMember;
  dashboardRoute?: string;
  message?: string;
}> {
  const res = await fetch('/api/easybuy/staff/bootstrap-claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.success && data?.token && data?.staff) {
    setActiveEasyBuyStaffSession(data.token, data.staff);
    return {
      success: true,
      staff: data.staff,
      dashboardRoute: data.dashboardRoute,
      message: data.message,
    };
  }
  return { success: false, message: data?.message || 'Setup failed.' };
}

export async function loginEasyBuyStaff(
  personalCode: string,
  email: string,
  password: string
): Promise<{
  success: boolean;
  staff?: EasyBuyStaffMember;
  dashboardRoute?: string;
  code?: string;
  message?: string;
}> {
  const res = await fetch('/api/easybuy/staff/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ personalCode, email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && data?.success && data?.token && data?.staff) {
    setActiveEasyBuyStaffSession(data.token, data.staff);
    return {
      success: true,
      staff: data.staff,
      dashboardRoute: data.dashboardRoute,
    };
  }
  return {
    success: false,
    code: data?.code,
    message: data?.message || 'Login failed.',
  };
}

export async function logoutEasyBuyStaff(): Promise<void> {
  try {
    if (activeEasyBuyStaffToken) {
      await fetch('/api/easybuy/staff/logout', {
        method: 'POST',
        headers: getAuthHeaders(),
      });
    }
  } catch {
    // ignore
  } finally {
    clearEasyBuyStaffSession();
  }
}

export async function fetchEasyBuyWorkspace(): Promise<EasyBuyWorkspaceResponse | null> {
  if (!activeEasyBuyStaffToken) return null;
  const res = await fetch('/api/easybuy/ops/workspace', {
    headers: getAuthHeaders(),
    cache: 'no-store',
  });
  if (res.status === 401) {
    clearEasyBuyStaffSession();
    return null;
  }
  const data = await res.json().catch(() => null);
  if (data?.success && data?.me) {
    activeEasyBuyStaffProfile = data.me;
    return data as EasyBuyWorkspaceResponse;
  }
  return null;
}

export async function syncEasyBuyPublicProductsToStore(): Promise<EasyBuyProduct[]> {
  try {
    const res = await fetch(`/api/easybuy/products?_t=${Date.now()}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    if (Array.isArray(data?.products)) {
      return data.products;
    }
  } catch {
    // non-fatal
  }
  return [];
}

async function staffRequest<T = any>(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  body?: any
): Promise<{ success: boolean; message?: string; data?: T }> {
  try {
    const res = await fetch(url, {
      method,
      headers: getAuthHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      clearEasyBuyStaffSession();
    }
    if (!res.ok || json?.success === false) {
      return {
        success: false,
        message: json?.message || `Action failed (${res.status})`,
        data: json,
      };
    }
    if (Array.isArray(json?.products)) {
      window.dispatchEvent(new CustomEvent('naznet_easybuy_updated'));
    }
    return { success: true, message: json?.message, data: json };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

// Staff Management (CEO & Main Super Admin -> easybuy_staffs collection)
function getEasyBuyStaffManagerHeaders(): Record<string, string> {
  if (activeEasyBuyStaffToken) {
    return getAuthHeaders();
  }
  return buildStaffAuthHeaders({ 'Content-Type': 'application/json' });
}

export async function adminFetchEasyBuyStaffList(): Promise<{
  success: boolean;
  items: EasyBuyStaffMember[];
  activityLogs: EasyBuyActivityLog[];
  requiresAuth?: boolean;
  message?: string;
}> {
  try {
    const res = await fetch('/api/easybuy/staff/list', {
      headers: getEasyBuyStaffManagerHeaders(),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      return {
        success: false,
        items: [],
        activityLogs: [],
        requiresAuth: true,
        message: data?.message || 'Super Admin or EasyBuy CEO authentication required.',
      };
    }
    if (!res.ok || data?.success === false) {
      return {
        success: false,
        items: [],
        activityLogs: [],
        message: data?.message || 'Failed to load EasyBuy staff directory.',
      };
    }
    return {
      success: true,
      items: Array.isArray(data?.items) ? data.items : [],
      activityLogs: Array.isArray(data?.activityLogs) ? data.activityLogs : [],
    };
  } catch (err: any) {
    return {
      success: false,
      items: [],
      activityLogs: [],
      message: err?.message || 'Network error while loading EasyBuy staff.',
    };
  }
}

async function managerStaffRequest<T = any>(
  url: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: any
): Promise<{ success: boolean; message?: string; requiresAuth?: boolean; data?: T }> {
  try {
    const res = await fetch(url, {
      method,
      headers: getEasyBuyStaffManagerHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) {
      return {
        success: false,
        requiresAuth: true,
        message: json?.message || 'Authentication required.',
        data: json,
      };
    }
    if (!res.ok || json?.success === false) {
      return {
        success: false,
        message: json?.message || `Action failed (${res.status})`,
        data: json,
      };
    }
    return { success: true, message: json?.message, data: json };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Network error.' };
  }
}

export const ebAddStaff = (payload: {
  name: string;
  email: string;
  phone: string;
  role: EasyBuyStaffRole;
  personalCode: string;
  salary: number;
  commissionNote?: string;
  branch?: string;
  photo?: string;
  status?: 'active' | 'suspended';
  permissions?: string[];
  password: string;
}) => managerStaffRequest<{ staff?: EasyBuyStaffMember }>('/api/easybuy/staff', 'POST', payload);

export const ebUpdateStaff = (
  staffId: string,
  payload: {
    name?: string;
    email?: string;
    phone?: string;
    role?: EasyBuyStaffRole;
    personalCode?: string;
    salary?: number;
    commissionNote?: string;
    branch?: string;
    photo?: string;
    permissions?: string[];
    status?: 'active' | 'suspended';
    newPassword?: string;
  }
) =>
  managerStaffRequest<{ staff?: EasyBuyStaffMember }>(
    `/api/easybuy/staff/${encodeURIComponent(staffId)}`,
    'PATCH',
    payload
  );

export const ebRegenerateStaffCode = (staffId: string) =>
  managerStaffRequest<{ personalCode?: string; staff?: EasyBuyStaffMember }>(
    `/api/easybuy/staff/${encodeURIComponent(staffId)}/regenerate-code`,
    'POST',
    {}
  );

export const ebResetStaffPassword = (staffId: string, newPassword?: string) =>
  managerStaffRequest<{ generatedPassword?: string; staff?: EasyBuyStaffMember }>(
    `/api/easybuy/staff/${encodeURIComponent(staffId)}/reset-password`,
    'POST',
    newPassword ? { newPassword } : {}
  );

export const ebDeleteStaff = (staffId: string) =>
  managerStaffRequest(`/api/easybuy/staff/${encodeURIComponent(staffId)}`, 'DELETE');

export const ebConvertDemoStaffToReal = (staffId: string) =>
  managerStaffRequest<{ staff?: EasyBuyStaffMember }>(
    `/api/easybuy/staff/${encodeURIComponent(staffId)}/convert-to-real`,
    'POST',
    {}
  );

export async function ebImpersonateDemoStaff(staffId: string): Promise<{
  success: boolean;
  staff?: EasyBuyStaffMember;
  dashboardRoute?: string;
  impersonation?: EasyBuyImpersonationMeta;
  message?: string;
}> {
  try {
    const res = await fetch(
      `/api/easybuy/staff/admin/impersonate/${encodeURIComponent(staffId)}`,
      {
        method: 'POST',
        headers: getEasyBuyStaffManagerHeaders(),
        body: JSON.stringify({}),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.token || !data?.staff) {
      return {
        success: false,
        message: data?.message || 'Could not open DEMO account.',
      };
    }

    // Preserve any existing non-impersonated EasyBuy CEO token so Back to Admin restores cleanly
    if (
      activeEasyBuyStaffToken &&
      activeEasyBuyStaffProfile &&
      !activeEasyBuyImpersonation?.isDemoImpersonation
    ) {
      previousEasyBuySessionBeforeImpersonation = {
        token: activeEasyBuyStaffToken,
        staff: activeEasyBuyStaffProfile,
      };
    }

    const meta: EasyBuyImpersonationMeta = data.impersonation || {
      isDemoImpersonation: true,
      impersonatedBy: 'Super Admin',
      openedAt: new Date().toISOString(),
    };
    setActiveEasyBuyStaffSession(data.token, data.staff, meta);
    return {
      success: true,
      staff: data.staff,
      dashboardRoute: data.dashboardRoute,
      impersonation: meta,
      message: data.message,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Network error while opening DEMO account.',
    };
  }
}

// EasyBuy Settings (CEO Only)
export const ebSaveEasyBuySettings = (settings: Partial<EasyBuySettings>) =>
  staffRequest('/api/easybuy/settings', 'PUT', settings);

// Tasks & Daily Reports (Manager / CEO)
export const ebAssignTask = (payload: {
  title: string;
  notes: string;
  assignedToStaffId: string;
}) => staffRequest('/api/easybuy/ops/tasks', 'POST', payload);

export const ebUpdateTaskStatus = (taskId: string, status: 'open' | 'in_progress' | 'completed') =>
  staffRequest(`/api/easybuy/ops/tasks/${encodeURIComponent(taskId)}`, 'PATCH', { status });

export const ebSubmitDailyReport = (highlights: string) =>
  staffRequest('/api/easybuy/ops/daily-reports', 'POST', { highlights });

// Loan Applications (Loan Officer <=250k, Manager <=100k, CEO unlimited)
export const ebReviewLoanApplication = (
  appId: string,
  decision: 'approve' | 'reject',
  reason?: string
) =>
  staffRequest(`/api/easybuy/applications/${encodeURIComponent(appId)}/admin-review`, 'POST', {
    decision,
    reason,
  });

export const ebNotifyFundWallet = (appId: string) =>
  staffRequest(`/api/easybuy/applications/${encodeURIComponent(appId)}/notify-fund`, 'POST', {});

// Finance: Refunds, Cash Confirm, Salaries
export const ebApproveRefund = (appId: string) =>
  staffRequest(`/api/easybuy/ops/refunds/${encodeURIComponent(appId)}/approve`, 'POST', {});

export const ebSubmitCashCollection = (payload: {
  orderId: string;
  amount: number;
  paymentType: 'first_deposit' | 'weekly_payment';
  receiptPhoto?: string;
  notes?: string;
}) => staffRequest('/api/easybuy/ops/cash-collections', 'POST', payload);

export const ebConfirmCashCollection = (
  id: string,
  decision: 'confirm' | 'reject',
  reason?: string
) =>
  staffRequest(`/api/easybuy/ops/cash-collections/${encodeURIComponent(id)}/confirm`, 'POST', {
    decision,
    reason,
  });

export const ebPayStaffSalary = (payload: {
  staffId: string;
  bonusAmount?: number;
  monthLabel?: string;
}) => staffRequest('/api/easybuy/ops/salaries/pay', 'POST', payload);

// Products & Warehouse
export const ebCreateProduct = (payload: Partial<EasyBuyProduct>) =>
  staffRequest('/api/easybuy/ops/products', 'POST', payload);

export const ebUpdateProduct = (id: string | number, payload: Partial<EasyBuyProduct>) =>
  staffRequest(`/api/easybuy/ops/products/${encodeURIComponent(String(id))}`, 'PATCH', payload);

export const ebDeleteProduct = (id: string | number) =>
  staffRequest(`/api/easybuy/ops/products/${encodeURIComponent(String(id))}`, 'DELETE');

export const ebRecordWarehouseStock = (payload: {
  productId: string | number;
  type: 'stock_in' | 'stock_out' | 'audit_adjust';
  quantity: number;
  physicalMatchesApp: boolean;
  notes?: string;
}) => staffRequest('/api/easybuy/ops/warehouse/stock', 'POST', payload);

// Unions (Union Manager / Manager / CEO)
export const ebReviewUnion = (unionId: string, decision: 'approve' | 'reject', reason?: string) =>
  staffRequest(`/api/easybuy/unions/${encodeURIComponent(unionId)}/admin-review`, 'POST', {
    decision,
    reason,
  });

export const ebSetUnionStatus = (unionId: string, status: 'active' | 'closed' | 'rejected', reason?: string) =>
  staffRequest(`/api/easybuy/ops/unions/${encodeURIComponent(unionId)}/status`, 'POST', {
    status,
    reason,
  });

export const ebUpdateUnionDueRule = (overdueGraceHours: number) =>
  staffRequest('/api/easybuy/ops/unions/due-rule', 'POST', { overdueGraceHours });

export async function ebFetchUnionLeaderDashboard(
  unionId: string
): Promise<EasyBuyLeaderDashboardResponse | null> {
  const res = await fetch(
    `/api/easybuy/unions/${encodeURIComponent(unionId)}/leader-dashboard`,
    { headers: getAuthHeaders(), cache: 'no-store' }
  );
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as EasyBuyLeaderDashboardResponse | null;
}

// Collection Officer
export const ebLogCollectionContact = (payload: {
  orderId: string;
  orderCode: string;
  userName: string;
  userPhone: string;
  actionType: 'reminder_sent' | 'called' | 'marked_contacted';
  note: string;
}) => staffRequest('/api/easybuy/ops/collection/contact', 'POST', payload);

export const ebRecommendBlacklist = (payload: {
  userId: string;
  userName: string;
  userUID: string;
  userPhone: string;
  orderCode: string;
  daysOverdue: number;
  amountOwed: number;
  reason: string;
}) => staffRequest('/api/easybuy/ops/blacklist', 'POST', payload);

export const ebReviewBlacklist = (id: string, decision: 'approve' | 'reject') =>
  staffRequest(`/api/easybuy/ops/blacklist/${encodeURIComponent(id)}/review`, 'POST', {
    decision,
  });

// Support Tickets & FAQs
export const ebCreateTicket = (payload: {
  userName: string;
  userUID: string;
  userPhone: string;
  subject: string;
  category: string;
  message: string;
}) => staffRequest('/api/easybuy/ops/tickets', 'POST', payload);

export const ebUpdateTicket = (
  ticketId: string,
  payload: { reply?: string; status?: 'open' | 'escalated_loans' | 'escalated_finance' | 'resolved' }
) => staffRequest(`/api/easybuy/ops/tickets/${encodeURIComponent(ticketId)}`, 'PATCH', payload);

export const ebAddFaq = (payload: {
  question: string;
  answer: string;
  language: 'Hausa' | 'English';
}) => staffRequest('/api/easybuy/ops/faqs', 'POST', payload);

export const ebDeleteFaq = (faqId: string) =>
  staffRequest(`/api/easybuy/ops/faqs/${encodeURIComponent(faqId)}`, 'DELETE');

// Delivery Officer
export const ebUpdateDelivery = (
  deliveryId: string,
  payload: {
    status?: 'picked' | 'delivered';
    riderName?: string;
    riderPhone?: string;
    proofPhoto?: string;
  }
) => staffRequest(`/api/easybuy/ops/deliveries/${encodeURIComponent(deliveryId)}`, 'PATCH', payload);

// Field Agent
export const ebRegisterAgentCustomer = (payload: {
  fullName: string;
  phone: string;
  nin: string;
  address: string;
}) => staffRequest('/api/easybuy/ops/agent/customers', 'POST', payload);

// Accountant Expenses
export const ebSubmitExpense = (payload: {
  title: string;
  category: string;
  amount: number;
  receiptPhoto?: string;
  notes?: string;
}) => staffRequest('/api/easybuy/ops/expenses', 'POST', payload);

export const ebReviewExpense = (id: string, decision: 'approve' | 'reject', reason?: string) =>
  staffRequest(`/api/easybuy/ops/expenses/${encodeURIComponent(id)}/review`, 'POST', {
    decision,
    reason,
  });
