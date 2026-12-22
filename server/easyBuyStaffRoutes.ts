import type { Express, Request, Response } from 'express';
import crypto from 'crypto';
import type {
  EasyBuyStaffRole,
  EasyBuyStaffMember,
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
} from '../src/lib/easyBuyStaffTypes.ts';
import {
  EASYBUY_ROLE_META,
  EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE,
  generateEasyBuyPersonalCode,
} from '../src/lib/easyBuyStaffTypes.ts';

export interface EasyBuyStaffAuthContext {
  staffId: string;
  staffCode: string;
  personalCode: string;
  name: string;
  email: string;
  role: EasyBuyStaffRole;
  status: 'active' | 'suspended';
  isDemoImpersonation?: boolean;
  impersonatedBy?: string;
}

interface InternalEasyBuyStaffRecord extends Omit<EasyBuyStaffMember, 'isOnline'> {
  passwordHash?: string;
}

export interface ServerEasyBuyProduct {
  id: string | number;
  name: string;
  myCost: number;
  sellPrice: number;
  stock: number;
  category: string;
  image: string;
  images: string[];
  mainImage: string;
  imageCount: number;
  description?: string;
  isVisible: boolean;
  requiredStarsOverride?: 2 | 3 | 4 | 5;
  defaultDurationWeeks?: 2 | 4 | 6 | 8 | 12;
  downPercentOverride?: number;
}

interface EasyBuyOpsPersistedState {
  bootstrapped: boolean;
  staff: InternalEasyBuyStaffRecord[];
  products: ServerEasyBuyProduct[];
  activityLogs: EasyBuyActivityLog[];
  tasks: EasyBuyStaffTask[];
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
  dailyReports: EasyBuyDailyReport[];
  unionMemberRequests: EasyBuyUnionAddMemberRequest[];
}

export interface EasyBuyStaffBridgeDeps {
  pocketbaseUpstream: string;
  resolveServerPbSuperuserToken: (req: Request, allowFallback?: boolean) => Promise<string | null>;
  fetchEasyBuyProductsFromPb: (
    suToken: string | null,
    options?: { includeHidden?: boolean }
  ) => Promise<{ ok: boolean; products: any[]; error?: string }>;
  createEasyBuyProductInPb: (
    input: any,
    writeToken: string | null,
    suToken: string | null
  ) => Promise<{ ok: boolean; product?: any; status?: number; error?: string }>;
  updateEasyBuyProductInPb: (
    productId: string,
    input: any,
    writeToken: string | null,
    suToken: string | null
  ) => Promise<{ ok: boolean; product?: any; status?: number; error?: string }>;
  deleteEasyBuyProductInPb: (
    productId: string,
    writeToken: string | null,
    suToken: string | null
  ) => Promise<{ ok: boolean; status?: number; error?: string }>;
  fetchEasyBuySettingsFromPb: (suToken: string | null) => Promise<any>;
  fetchEasyBuyApplicationsFromPb: (suToken: string | null, userId?: string) => Promise<any[]>;
  fetchEasyBuyOrdersFromPb: (suToken: string | null, userId?: string) => Promise<any[]>;
  fetchAllEasyBuyUnionsFromPb: (suToken: string | null) => Promise<any[]>;
  persistEasyBuyApplicationToPb: (app: any, isNew: boolean, suToken: string | null) => Promise<any>;
  persistEasyBuyOrderToPb: (order: any, isNew: boolean, suToken: string | null) => Promise<any>;
  persistEasyBuyUnionToPb: (union: any, isNew: boolean, suToken: string | null) => Promise<any>;
  persistEasyBuySettings: (nextSettings: any, actorName: string, suToken: string | null) => Promise<any>;
  recordUserMainBalanceMutation: (
    params: {
      userId: string;
      userPhone: string;
      type: 'sale' | 'refund';
      service: string;
      details: string;
      amount: number;
      reference: string;
      orderId?: string;
    },
    suToken: string | null
  ) => Promise<{ ok: boolean; newBalance: number; txId?: string; error?: string }>;
  getServerUserMainBalance: (
    userId: string,
    suToken: string | null
  ) => Promise<{ balance: number; txCount: number; user?: any }>;
  computeServerUserStars: (txCount: number) => { stars: number; level: string };
  resolveMainSuperAdminCaller?: (
    req: Request
  ) => Promise<{
    staffId: string;
    staffName: string;
    staffCode: string;
    role: string;
    isPbSuperAdmin?: boolean;
  } | null>;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000; // Green dot if active in last 5 minutes
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const TOKEN_SECRET = crypto.randomBytes(32).toString('hex');
const DEFAULT_INITIAL_STAFF_PASS = ['Easy', 'Buy', '123'].join('');

const VALID_ROLES = new Set<EasyBuyStaffRole>(Object.keys(EASYBUY_ROLE_META) as EasyBuyStaffRole[]);

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored?: string): boolean {
  if (!stored || !stored.startsWith('scrypt:')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signEasyBuyStaffToken(payload: {
  staffId: string;
  staffCode: string;
  personalCode: string;
  role: EasyBuyStaffRole;
  exp: number;
  isDemoImpersonation?: boolean;
  impersonatedBy?: string;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `ebstaff.${encoded}.${sig}`;
}

function verifyEasyBuyStaffToken(
  token: string
): {
  staffId: string;
  staffCode: string;
  personalCode?: string;
  role: EasyBuyStaffRole;
  exp: number;
  isDemoImpersonation?: boolean;
  impersonatedBy?: string;
} | null {
  if (!token || !token.startsWith('ebstaff.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!safeTimingEqual(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.staffId || !parsed?.role || !VALID_ROLES.has(parsed.role)) return null;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) return trimmed.length < 700_000;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const SEEDED_PERSONAL_CODES_BY_UID: Record<string, string> = {
  'STAFF-EB-001': 'EB-CEO-001-4821',
  'STAFF-EB-002': 'EB-MGR-002-9134',
  'STAFF-EB-003': 'EB-FIN-003-7712',
  'STAFF-EB-004': 'EB-PRD-004-2215',
  'STAFF-EB-005': 'EB-ORDER-005-5567',
  'STAFF-EB-006': 'EB-ORDER-006-3390',
  'STAFF-EB-007': 'EB-UNI-007-8841',
  'STAFF-EB-008': 'EB-COL-008-1123',
  'STAFF-EB-009': 'EB-COL-009-9902',
  'STAFF-EB-010': 'EB-SUP-010-4456',
  'STAFF-EB-011': 'EB-DLV-011-7789',
  'STAFF-EB-012': 'EB-WHS-012-6654',
  'STAFF-EB-013': 'EB-AGT-013-2233',
  'STAFF-EB-014': 'EB-ACC-014-1188',
};

const SEEDED_DEMO_STAFF_UIDS = new Set<string>(Object.keys(SEEDED_PERSONAL_CODES_BY_UID));

function createInitialSeedStaff(): InternalEasyBuyStaffRecord[] {
  const now = new Date().toISOString();
  const seed: Array<{
    staffCode: string;
    personalCode: string;
    name: string;
    email: string;
    phone: string;
    role: EasyBuyStaffRole;
    salary: number;
    commissionNote?: string;
  }> = [
    {
      staffCode: 'STAFF-EB-001',
      personalCode: 'EB-CEO-001-4821',
      name: 'Nazif Bello',
      email: 'ceo@easybuy.com',
      phone: '08166874297',
      role: 'easybuy_ceo',
      salary: 0,
      commissionNote: 'Super Admin / CEO',
    },
    {
      staffCode: 'STAFF-EB-002',
      personalCode: 'EB-MGR-002-9134',
      name: 'Musa Ibrahim',
      email: 'musa@easybuy.naznet.ng',
      phone: '08031000002',
      role: 'easybuy_manager',
      salary: 150000,
    },
    {
      staffCode: 'STAFF-EB-003',
      personalCode: 'EB-FIN-003-7712',
      name: 'Aisha Mohammed',
      email: 'aisha@easybuy.naznet.ng',
      phone: '08031000003',
      role: 'easybuy_finance',
      salary: 120000,
    },
    {
      staffCode: 'STAFF-EB-004',
      personalCode: 'EB-PRD-004-2215',
      name: 'Sagir Ajala',
      email: 'sagir@easybuy.naznet.ng',
      phone: '08031000004',
      role: 'easybuy_products',
      salary: 110000,
    },
    {
      staffCode: 'STAFF-EB-005',
      personalCode: 'EB-ORDER-005-5567',
      name: 'Fatima Usman',
      email: 'fatima@easybuy.naznet.ng',
      phone: '08031000005',
      role: 'easybuy_loans',
      salary: 100000,
    },
    {
      staffCode: 'STAFF-EB-006',
      personalCode: 'EB-ORDER-006-3390',
      name: 'Halima Sani',
      email: 'halima@easybuy.naznet.ng',
      phone: '08031000006',
      role: 'easybuy_loans',
      salary: 100000,
    },
    {
      staffCode: 'STAFF-EB-007',
      personalCode: 'EB-UNI-007-8841',
      name: 'Yusuf Abdullahi',
      email: 'yusuf@easybuy.naznet.ng',
      phone: '08031000007',
      role: 'easybuy_unions',
      salary: 100000,
    },
    {
      staffCode: 'STAFF-EB-008',
      personalCode: 'EB-COL-008-1123',
      name: 'Ibrahim Musa',
      email: 'ibrahim@easybuy.naznet.ng',
      phone: '08031000008',
      role: 'easybuy_collection',
      salary: 80000,
      commissionNote: '+ Recovery Commission',
    },
    {
      staffCode: 'STAFF-EB-009',
      personalCode: 'EB-COL-009-9902',
      name: 'Zainab Ahmed',
      email: 'zainab@easybuy.naznet.ng',
      phone: '08031000009',
      role: 'easybuy_collection',
      salary: 80000,
      commissionNote: '+ Recovery Commission',
    },
    {
      staffCode: 'STAFF-EB-010',
      personalCode: 'EB-SUP-010-4456',
      name: 'Abubakar Tajuddin',
      email: 'abubakar@easybuy.naznet.ng',
      phone: '08031000010',
      role: 'easybuy_support',
      salary: 80000,
    },
    {
      staffCode: 'STAFF-EB-011',
      personalCode: 'EB-DLV-011-7789',
      name: 'Maryam Bello',
      email: 'maryam@easybuy.naznet.ng',
      phone: '08031000011',
      role: 'easybuy_delivery',
      salary: 70000,
      commissionNote: '+ ₦500 per delivery',
    },
    {
      staffCode: 'STAFF-EB-012',
      personalCode: 'EB-WHS-012-6654',
      name: 'Usman Ali',
      email: 'usman@easybuy.naznet.ng',
      phone: '08031000012',
      role: 'easybuy_warehouse',
      salary: 75000,
    },
    {
      staffCode: 'STAFF-EB-013',
      personalCode: 'EB-AGT-013-2233',
      name: 'Khadija Sani',
      email: 'khadija@easybuy.naznet.ng',
      phone: '08031000013',
      role: 'easybuy_agent',
      salary: 60000,
      commissionNote: '+ ₦500 per completed loan',
    },
    {
      staffCode: 'STAFF-EB-014',
      personalCode: 'EB-ACC-014-1188',
      name: 'Aliyu Hassan',
      email: 'aliyu@easybuy.naznet.ng',
      phone: '08031000014',
      role: 'easybuy_accountant',
      salary: 100000,
    },
  ];

  return seed.map((s) => ({
    id: s.staffCode.toLowerCase(),
    staffCode: s.staffCode,
    personalCode: s.personalCode,
    name: s.name,
    email: s.email,
    phone: s.phone,
    role: s.role,
    salary: s.salary,
    commissionNote: s.commissionNote,
    status: 'active',
    is_demo: true,
    staff_type: 'demo',
    passwordHash: hashPasswordScrypt(DEFAULT_INITIAL_STAFF_PASS),
    lastActiveAt: null,
    createdAt: now,
  }));
}

function createInitialFaqs(): EasyBuyFaqItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'faq-1',
      question: 'Yaya zan sayi kaya a EasyBuy?',
      answer:
        'Ka kai akalla Taurari 2 (2 Stars), zabi kaya ko kara kaya a Cart cikin Goods Credit dinka, sannan ka cika fom din nema. Da zaran Admin ya amince, za a cire Down Payment daga EasyBuy Balance dinka (Monnify).',
      language: 'Hausa',
      updatedBy: 'Abubakar Tajuddin',
      updatedAt: now,
    },
    {
      id: 'faq-2',
      question: 'Mece ce Down Payment?',
      answer:
        'Down Payment kashi ne na kudin kaya (misali 20%) da kake biya ta Bank Transfer zuwa asusun Monnify na EasyBuy, sannan a cire daga EasyBuy Balance KAWAI idan an amince da bukatarka.',
      language: 'Hausa',
      updatedBy: 'Abubakar Tajuddin',
      updatedAt: now,
    },
    {
      id: 'faq-3',
      question: 'Yaya biyan mako-mako yake aiki?',
      answer:
        'Kowane mako bayan kwanaki 7 daga ranar amincewa, zaka biya kudin mako (Pay Small Small) ta hanyar Monnify Bank Transfer zuwa EasyBuy Balance dinka.',
      language: 'Hausa',
      updatedBy: 'Abubakar Tajuddin',
      updatedAt: now,
    },
  ];
}

function createInitialTickets(): EasyBuySupportTicket[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'tkt-init-1',
      ticketCode: 'EBT-1001',
      userName: 'Sagir Ajala',
      userUID: 'NAZ-493100',
      userPhone: '08034445566',
      subject: 'Receipt na bai fito ba bayan an approve',
      category: 'receipt',
      status: 'open',
      messages: [
        {
          id: 'msg-1',
          senderName: 'Sagir Ajala',
          senderType: 'user',
          message: 'Salam, an approve EasyBuy order na amma ina son ganin PDF receipt na.',
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

// Singleton in-memory EasyBuy Ops store (synced to PocketBase `easybuy_settings` doc `ops_state_v1` when available)
const opsState: EasyBuyOpsPersistedState = {
  bootstrapped: true,
  staff: createInitialSeedStaff(),
  products: [],
  activityLogs: [],
  tasks: [],
  cashCollections: [],
  salaryPayments: [],
  expenses: [],
  tickets: createInitialTickets(),
  faqs: createInitialFaqs(),
  deliveries: [],
  stockMovements: [],
  agentCustomers: [],
  blacklistRequests: [],
  blacklistedUserIds: [],
  collectionNotes: [],
  dailyReports: [],
  unionMemberRequests: [],
};

let pbOpsStateRecordId: string | null = null;
let opsLoadedFromPb = false;

function toPublicStaff(rec: InternalEasyBuyStaffRecord): EasyBuyStaffMember {
  const lastMs = rec.lastActiveAt ? Date.parse(rec.lastActiveAt) : 0;
  const isOnline =
    rec.status === 'active' && Number.isFinite(lastMs) && lastMs > 0 && Date.now() - lastMs <= ONLINE_WINDOW_MS;
  const isDemo = rec.is_demo === true && rec.staff_type !== 'real';
  return {
    id: rec.id,
    staffCode: rec.staffCode,
    personalCode: rec.personalCode || SEEDED_PERSONAL_CODES_BY_UID[rec.staffCode] || rec.staffCode,
    name: rec.name,
    email: rec.email,
    phone: rec.phone,
    role: rec.role,
    salary: rec.salary,
    commissionNote: rec.commissionNote,
    branch: rec.branch || 'Jos Main',
    photo: rec.photo || '',
    permissions:
      Array.isArray(rec.permissions) && rec.permissions.length > 0
        ? rec.permissions
        : [...(EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE[rec.role] || [])],
    status: rec.status,
    is_demo: isDemo,
    staff_type: isDemo ? 'demo' : 'real',
    lastLoginAt: rec.lastLoginAt || rec.lastActiveAt || null,
    lastActiveAt: rec.lastActiveAt,
    isOnline,
    createdAt: rec.createdAt,
  };
}

function appendActivityLog(
  caller: EasyBuyStaffAuthContext,
  action: string,
  details: string
): void {
  opsState.activityLogs.unshift({
    id: `log-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    staffId: caller.staffId,
    staffName: caller.name,
    staffCode: caller.staffCode,
    personalCode: caller.personalCode || caller.staffCode,
    role: caller.role,
    action,
    details,
    createdAt: new Date().toISOString(),
  });
  if (opsState.activityLogs.length > 300) {
    opsState.activityLogs.length = 300;
  }
}

export function resolveEasyBuyStaffFromRequest(req: Request): EasyBuyStaffAuthContext | null {
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!bearer.startsWith('ebstaff.')) return null;

  const decoded = verifyEasyBuyStaffToken(bearer);
  if (!decoded) return null;

  const liveRec = opsState.staff.find((s) => s.id === decoded.staffId);
  if (!liveRec || liveRec.status === 'suspended') return null;

  // Immediate invalidation if Super Admin / CEO regenerated this staff's personalCode
  if (
    decoded.personalCode &&
    liveRec.personalCode &&
    decoded.personalCode.toUpperCase() !== liveRec.personalCode.toUpperCase()
  ) {
    return null;
  }

  // Immediate invalidation if an impersonated demo account was converted to Real staff
  if (decoded.isDemoImpersonation && (liveRec.is_demo !== true || liveRec.staff_type !== 'demo')) {
    return null;
  }

  liveRec.lastActiveAt = new Date().toISOString();
  return {
    staffId: liveRec.id,
    staffCode: liveRec.staffCode,
    personalCode: liveRec.personalCode || SEEDED_PERSONAL_CODES_BY_UID[liveRec.staffCode] || liveRec.staffCode,
    name: liveRec.name,
    email: liveRec.email,
    role: liveRec.role,
    status: liveRec.status,
    isDemoImpersonation: Boolean(decoded.isDemoImpersonation),
    impersonatedBy: decoded.impersonatedBy,
  };
}

export function isEasyBuyUserBlacklisted(userId: string): boolean {
  return opsState.blacklistedUserIds.includes(String(userId || '').trim());
}

export interface VerifiedEasyBuyStaffCodeInfo {
  id: string;
  staffCode: string;
  personalCode: string;
  name: string;
  role: EasyBuyStaffRole;
  roleTitle: string;
  phone: string;
  branch: string;
  status: 'active' | 'suspended';
}

export function lookupEasyBuyStaffByCode(rawCode: string): VerifiedEasyBuyStaffCodeInfo | null {
  const normalized = String(rawCode || '').trim().toUpperCase();
  if (!normalized) return null;
  const matched = opsState.staff.find(
    (s) =>
      (s.personalCode && s.personalCode.trim().toUpperCase() === normalized) ||
      (SEEDED_PERSONAL_CODES_BY_UID[s.staffCode] &&
        SEEDED_PERSONAL_CODES_BY_UID[s.staffCode].toUpperCase() === normalized)
  );
  if (!matched || matched.status !== 'active') return null;
  const roleMeta = EASYBUY_ROLE_META[matched.role];
  return {
    id: matched.id,
    staffCode: matched.staffCode,
    personalCode: matched.personalCode || SEEDED_PERSONAL_CODES_BY_UID[matched.staffCode] || matched.staffCode,
    name: matched.name,
    role: matched.role,
    roleTitle: roleMeta?.title || matched.role,
    phone: matched.phone || '',
    branch: matched.branch || 'Jos Main',
    status: matched.status,
  };
}

export function onEasyBuyLoanSubmittedHook(params: {
  application: any;
  staff: VerifiedEasyBuyStaffCodeInfo;
}): void {
  const { application, staff } = params;
  appendActivityLog(
    {
      staffId: staff.id,
      staffCode: staff.staffCode,
      personalCode: staff.personalCode,
      name: staff.name,
      email: '',
      role: staff.role,
      status: 'active',
    },
    'LOAN_APPLICATION_SUBMITTED',
    `New EasyBuy Application ${application.appCode || application.id} submitted by ${
      application.customerName || application.userName
    } (${application.productName} • ₦${Number(application.sellPrice || 0).toLocaleString('en-NG')}) — Handling Staff: ${
      staff.name
    } [${staff.personalCode} • ${staff.roleTitle}]`
  );
}

/**
 * Called by server.ts whenever an EasyBuy loan is approved so Delivery Queue,
 * Stock Out, and Activity Log stay automatically synchronized in real time.
 */
export function onEasyBuyLoanApprovedHook(params: {
  order: any;
  application: any;
  reviewerName: string;
  reviewerRole?: EasyBuyStaffRole;
  reviewerStaffId?: string;
  reviewerStaffCode?: string;
  reviewerPersonalCode?: string;
}): void {
  const { order, application } = params;
  const now = new Date().toISOString();

  // 1. Auto-create Delivery record if not already present
  const existingDelivery = opsState.deliveries.find((d) => d.orderId === order.id);
  if (!existingDelivery) {
    const itemsSummary =
      Array.isArray(application?.items) && application.items.length > 0
        ? application.items.map((it: any) => `${it.name} (x${it.qty || 1})`).join(' + ')
        : String(order.productName || application?.productName || 'EasyBuy Product');
    opsState.deliveries.unshift({
      id: `del-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      orderId: String(order.id),
      orderCode: String(order.orderCode || order.id),
      userName: String(order.userName || application?.customerName || 'Customer'),
      userPhone: String(order.customerPhone || application?.customerPhone || ''),
      address: String(application?.homeAddress || 'Customer Address on File'),
      itemsSummary,
      totalAmount: Number(order.sellPrice || 0),
      status: 'pending_pickup',
      deliveryBonus: 500,
      createdAt: now,
    });
  }

  // 2. Auto-reduce product stock & log Warehouse Stock Out
  const itemsToDecrement: Array<{ productId: string | number; qty: number; name: string }> =
    Array.isArray(application?.items) && application.items.length > 0
      ? application.items.map((it: any) => ({
          productId: it.productId,
          qty: Math.max(1, Number(it.qty) || 1),
          name: String(it.name || 'Product'),
        }))
      : [
          {
            productId: application?.productId ?? order.productId,
            qty: 1,
            name: String(order.productName || 'Product'),
          },
        ];

  for (const dec of itemsToDecrement) {
    const prod = opsState.products.find(
      (p) =>
        String(p.id) === String(dec.productId) ||
        p.name.toLowerCase() === dec.name.toLowerCase()
    );
    if (prod) {
      const prevStock = Number(prod.stock || 0);
      const nextStock = Math.max(0, prevStock - dec.qty);
      prod.stock = nextStock;
      opsState.stockMovements.unshift({
        id: `stk-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        productId: prod.id,
        productName: prod.name,
        type: 'stock_out',
        quantity: dec.qty,
        previousStock: prevStock,
        newStock: nextStock,
        physicalMatchesApp: true,
        notes: `Auto Stock Out on EasyBuy Approval (${order.orderCode || order.id})`,
        recordedBy: params.reviewerName || 'EasyBuy System',
        createdAt: now,
      });
    }
  }

  // 3. Log staff activity (always tag with handling staff code when present)
  const handlingStaffCode = String(application?.staff_code || order?.staff_code || '').trim();
  const handlingStaffName = String(application?.staff_name || order?.staff_name || '').trim();
  const handlingStaffTag = handlingStaffCode
    ? ` | Handling Staff: ${handlingStaffName || 'Staff'} (${handlingStaffCode})`
    : '';

  if (params.reviewerStaffId && params.reviewerRole) {
    const revPersonalCode =
      params.reviewerPersonalCode || params.reviewerStaffCode || 'STAFF-EB';
    appendActivityLog(
      {
        staffId: params.reviewerStaffId,
        staffCode: params.reviewerStaffCode || 'STAFF-EB',
        personalCode: revPersonalCode,
        name: params.reviewerName,
        email: '',
        role: params.reviewerRole,
        status: 'active',
      },
      'LOAN_APPROVED',
      `${revPersonalCode} (${params.reviewerName}) approved ${order.orderCode || order.id} for ${
        order.userName
      } (₦${Number(order.sellPrice || 0).toLocaleString('en-NG')}) — First Deposit deducted & delivery queued.${handlingStaffTag}`
    );
  } else if (handlingStaffCode) {
    const matchedHandling = lookupEasyBuyStaffByCode(handlingStaffCode);
    appendActivityLog(
      {
        staffId: matchedHandling?.id || String(application?.staff_id || 'admin'),
        staffCode: matchedHandling?.staffCode || handlingStaffCode,
        personalCode: handlingStaffCode,
        name: handlingStaffName || matchedHandling?.name || 'EasyBuy Staff',
        email: '',
        role: matchedHandling?.role || 'easybuy_loans',
        status: 'active',
      },
      'LOAN_APPROVED',
      `${params.reviewerName || 'Admin'} approved ${order.orderCode || order.id} for ${
        order.userName
      } (₦${Number(order.sellPrice || 0).toLocaleString('en-NG')}) — First Deposit deducted & delivery queued.${handlingStaffTag}`
    );
  }
}

export function registerEasyBuyStaffRoutes(app: Express, deps: EasyBuyStaffBridgeDeps): void {
  function backfillMissingPersonalCodes(): boolean {
    let mutated = false;

    // 1. Ensure default EasyBuy CEO account exists automatically in DB if missing
    let ceoRec = opsState.staff.find((s) => s.role === 'easybuy_ceo');
    if (!ceoRec) {
      const now = new Date().toISOString();
      ceoRec = {
        id: 'staff-eb-001',
        staffCode: 'STAFF-EB-001',
        personalCode: 'EB-CEO-001-4821',
        name: 'Nazif Bello',
        email: 'ceo@easybuy.com',
        phone: '08166874297',
        role: 'easybuy_ceo',
        salary: 0,
        commissionNote: 'Super Admin / CEO',
        branch: 'Jos Main',
        status: 'active',
        is_demo: true,
        staff_type: 'demo',
        passwordHash: hashPasswordScrypt(DEFAULT_INITIAL_STAFF_PASS),
        lastActiveAt: null,
        createdAt: now,
      };
      opsState.staff.unshift(ceoRec);
      mutated = true;
    } else if (ceoRec.email.toLowerCase() === 'nazif@easybuy.naznet.ng') {
      ceoRec.email = 'ceo@easybuy.com';
      mutated = true;
    }

    // 2. Ensure every staff member has a scrypt passwordHash & explicit is_demo / staff_type flags
    for (const s of opsState.staff) {
      if (!s.passwordHash || !s.passwordHash.startsWith('scrypt:')) {
        s.passwordHash = hashPasswordScrypt(DEFAULT_INITIAL_STAFF_PASS);
        mutated = true;
      }
      if (typeof s.is_demo !== 'boolean') {
        const isSeededDemo = SEEDED_DEMO_STAFF_UIDS.has(String(s.staffCode || '').toUpperCase());
        s.is_demo = isSeededDemo;
        s.staff_type = isSeededDemo ? 'demo' : 'real';
        mutated = true;
      } else if (s.staff_type !== 'demo' && s.staff_type !== 'real') {
        s.staff_type = s.is_demo ? 'demo' : 'real';
        mutated = true;
      } else if (s.is_demo && s.staff_type === 'real') {
        s.is_demo = false;
        mutated = true;
      }
    }

    if (!opsState.bootstrapped) {
      opsState.bootstrapped = true;
      mutated = true;
    }

    // 3. Ensure every staff member has a unique personalCode (never use EB-LOAN-)
    const usedCodes: string[] = [];
    for (const s of opsState.staff) {
      if (s.personalCode && s.personalCode.trim()) {
        const sanitized = s.personalCode.trim().toUpperCase().replace(/EB-LOAN-/gi, 'EB-ORDER-');
        if (s.personalCode !== sanitized) {
          s.personalCode = sanitized;
          mutated = true;
        }
        usedCodes.push(s.personalCode);
      }
    }
    for (let idx = 0; idx < opsState.staff.length; idx++) {
      const s = opsState.staff[idx];
      if (!s.personalCode || !s.personalCode.trim()) {
        const seeded = SEEDED_PERSONAL_CODES_BY_UID[s.staffCode];
        if (seeded && !usedCodes.includes(seeded)) {
          s.personalCode = seeded;
          usedCodes.push(seeded);
          mutated = true;
        } else {
          const seqMatch = String(s.staffCode || '').match(/(\d+)$/);
          const seq = seqMatch ? parseInt(seqMatch[1], 10) : idx + 1;
          const generated = generateEasyBuyPersonalCode(s.role, seq, usedCodes);
          s.personalCode = generated;
          usedCodes.push(generated);
          mutated = true;
        }
      }
    }

    // 4. Backfill & sanitize personalCode / order codes on historical records
    const staffById = new Map(opsState.staff.map((s) => [s.id, s]));
    const staffByUid = new Map(opsState.staff.map((s) => [s.staffCode, s]));
    for (const log of opsState.activityLogs) {
      if (!log.personalCode) {
        const matched = staffById.get(log.staffId) || staffByUid.get(log.staffCode);
        log.personalCode =
          matched?.personalCode || SEEDED_PERSONAL_CODES_BY_UID[log.staffCode] || log.staffCode;
        mutated = true;
      } else if (/EB-LOAN-/i.test(log.personalCode)) {
        log.personalCode = log.personalCode.replace(/EB-LOAN-/gi, 'EB-ORDER-');
        mutated = true;
      }
      if (typeof log.details === 'string' && /EB-LOAN-/i.test(log.details)) {
        log.details = log.details.replace(/EB-LOAN-/gi, 'EB-ORDER-');
        mutated = true;
      }
    }
    for (const del of opsState.deliveries) {
      if (del.orderCode && /EB-LOAN-/i.test(del.orderCode)) {
        del.orderCode = del.orderCode.replace(/EB-LOAN-/gi, 'EB-ORDER-');
        mutated = true;
      }
      if (del.orderId && /EB-LOAN-/i.test(del.orderId)) {
        del.orderId = del.orderId.replace(/EB-LOAN-/gi, 'EB-ORDER-');
        mutated = true;
      }
    }
    for (const col of opsState.cashCollections) {
      if (col.orderCode && /EB-LOAN-/i.test(col.orderCode)) {
        col.orderCode = col.orderCode.replace(/EB-LOAN-/gi, 'EB-ORDER-');
        mutated = true;
      }
    }
    for (const note of opsState.collectionNotes) {
      if (note.orderCode && /EB-LOAN-/i.test(note.orderCode)) {
        note.orderCode = note.orderCode.replace(/EB-LOAN-/gi, 'EB-ORDER-');
        mutated = true;
      }
    }

    return mutated;
  }

  async function loadOpsStateFromPbIfNeeded(suToken: string | null): Promise<void> {
    if (opsLoadedFromPb || !suToken) return;
    opsLoadedFromPb = true;
    try {
      const res = await fetch(
        `${deps.pocketbaseUpstream}/api/collections/easybuy_settings/records?perPage=50`,
        {
          headers: { Accept: 'application/json', Authorization: `Bearer ${suToken}` },
        }
      );
      if (!res.ok) {
        backfillMissingPersonalCodes();
        return;
      }
      const data = (await res.json().catch(() => ({}))) as any;
      const items = Array.isArray(data?.items) ? data.items : [];
      const opsDoc = items.find((r: any) => String(r?.settingKey || '') === 'ops_state_v1');
      let foundInPb = false;
      if (opsDoc && typeof opsDoc.settingsJson === 'string' && opsDoc.settingsJson.trim()) {
        foundInPb = true;
        pbOpsStateRecordId = String(opsDoc.id || '');
        const parsed = JSON.parse(opsDoc.settingsJson) as Partial<EasyBuyOpsPersistedState>;
        if (typeof parsed.bootstrapped === 'boolean') opsState.bootstrapped = parsed.bootstrapped;
        if (Array.isArray(parsed.staff) && parsed.staff.length > 0) opsState.staff = parsed.staff;
        if (Array.isArray(parsed.activityLogs)) opsState.activityLogs = parsed.activityLogs;
        if (Array.isArray(parsed.tasks)) opsState.tasks = parsed.tasks;
        if (Array.isArray(parsed.cashCollections)) opsState.cashCollections = parsed.cashCollections;
        if (Array.isArray(parsed.salaryPayments)) opsState.salaryPayments = parsed.salaryPayments;
        if (Array.isArray(parsed.expenses)) opsState.expenses = parsed.expenses;
        if (Array.isArray(parsed.tickets)) opsState.tickets = parsed.tickets;
        if (Array.isArray(parsed.faqs) && parsed.faqs.length > 0) opsState.faqs = parsed.faqs;
        if (Array.isArray(parsed.deliveries)) opsState.deliveries = parsed.deliveries;
        if (Array.isArray(parsed.stockMovements)) opsState.stockMovements = parsed.stockMovements;
        if (Array.isArray(parsed.agentCustomers)) opsState.agentCustomers = parsed.agentCustomers;
        if (Array.isArray(parsed.blacklistRequests))
          opsState.blacklistRequests = parsed.blacklistRequests;
        if (Array.isArray(parsed.blacklistedUserIds))
          opsState.blacklistedUserIds = parsed.blacklistedUserIds;
        if (Array.isArray(parsed.collectionNotes)) opsState.collectionNotes = parsed.collectionNotes;
        if (Array.isArray(parsed.dailyReports)) opsState.dailyReports = parsed.dailyReports;
        if (Array.isArray(parsed.unionMemberRequests))
          opsState.unionMemberRequests = parsed.unionMemberRequests;
      }
      const mutated = backfillMissingPersonalCodes();
      if (!foundInPb || mutated) {
        await saveOpsStateToPb(suToken, 'System Auto-Seed');
      }
    } catch {
      backfillMissingPersonalCodes();
    }
  }

  async function saveOpsStateToPb(suToken: string | null, updatedBy: string): Promise<void> {
    if (!suToken) return;
    try {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${suToken}`,
      };
      const payload = {
        settingKey: 'ops_state_v1',
        settingsJson: JSON.stringify(opsState),
        updatedBy,
      };
      if (pbOpsStateRecordId) {
        const patchRes = await fetch(
          `${deps.pocketbaseUpstream}/api/collections/easybuy_settings/records/${encodeURIComponent(
            pbOpsStateRecordId
          )}`,
          { method: 'PATCH', headers, body: JSON.stringify(payload) }
        ).catch(() => null);
        if (patchRes?.ok) return;
      }
      const createRes = await fetch(
        `${deps.pocketbaseUpstream}/api/collections/easybuy_settings/records`,
        { method: 'POST', headers, body: JSON.stringify(payload) }
      ).catch(() => null);
      if (createRes?.ok) {
        const created = (await createRes.json().catch(() => ({}))) as any;
        if (created?.id) pbOpsStateRecordId = String(created.id);
      }
    } catch {
      // Non-fatal
    }
  }

  function requireEasyBuyStaff(
    req: Request,
    res: Response,
    allowedRoles?: EasyBuyStaffRole[]
  ): EasyBuyStaffAuthContext | null {
    const caller = resolveEasyBuyStaffFromRequest(req);
    if (!caller) {
      res.status(401).json({
        success: false,
        message: 'EasyBuy Staff sign-in required. Please log in at /easybuy-staff-login.',
      });
      return null;
    }
    if (allowedRoles && !allowedRoles.includes(caller.role)) {
      const myTitle = EASYBUY_ROLE_META[caller.role]?.shortTitle || caller.role;
      const reqTitles = allowedRoles
        .map((r) => EASYBUY_ROLE_META[r]?.shortTitle || r)
        .join(' / ');
      res.status(403).json({
        success: false,
        code: 'ROLE_FORBIDDEN',
        message: `Access Denied - You are ${myTitle}, not ${reqTitles}.`,
        yourRole: caller.role,
        yourDashboard: EASYBUY_ROLE_META[caller.role]?.route || '/easybuy-staff-login',
      });
      return null;
    }
    return caller;
  }

  function computeCompanyWallet(applications: any[], orders: any[]): EasyBuyCompanyWalletSummary {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    let totalFirstDepositsIn = 0;
    let totalWeeklyCollectedIn = 0;
    let collectedToday = 0;

    for (const ord of orders) {
      const dep = Math.max(0, Number(ord.downPaymentPaid ?? ord.downAmount ?? 0) || 0);
      totalFirstDepositsIn += dep;
      if (String(ord.createdAt || '').startsWith(todayPrefix)) {
        collectedToday += dep;
      }
      const paidTotal = Math.max(0, Number(ord.totalPaid ?? ord.paidAmount ?? 0) || 0);
      totalWeeklyCollectedIn += paidTotal;
      if (Array.isArray(ord.schedule)) {
        for (const row of ord.schedule) {
          if (row?.paid && String(row.paidAt || '').startsWith(todayPrefix)) {
            collectedToday += Math.max(0, Number(row.amount || 0));
          }
        }
      }
    }

    const totalCashConfirmedIn = opsState.cashCollections
      .filter((c) => c.status === 'confirmed')
      .reduce((s, c) => s + Number(c.amount || 0), 0);

    const cashConfirmedToday = opsState.cashCollections
      .filter((c) => c.status === 'confirmed' && String(c.confirmedAt || '').startsWith(todayPrefix))
      .reduce((s, c) => s + Number(c.amount || 0), 0);

    const totalRefundsOut = applications
      .filter((a) => a.refunded)
      .reduce((s, a) => s + Math.max(0, Number(a.downPaymentAmount || a.downAmount || 0)), 0);

    const totalSalariesOut = opsState.salaryPayments.reduce(
      (s, p) => s + Math.max(0, Number(p.totalPaid || 0)),
      0
    );

    const totalExpensesOut = opsState.expenses
      .filter((e) => e.status === 'approved')
      .reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);

    const expensesToday = opsState.expenses
      .filter((e) => e.status === 'approved' && String(e.reviewedAt || '').startsWith(todayPrefix))
      .reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);

    const salariesToday = opsState.salaryPayments
      .filter((p) => String(p.paidAt || '').startsWith(todayPrefix))
      .reduce((s, p) => s + Math.max(0, Number(p.totalPaid || 0)), 0);

    const totalIn = totalFirstDepositsIn + totalWeeklyCollectedIn + totalCashConfirmedIn;
    const totalOut = totalRefundsOut + totalSalariesOut + totalExpensesOut;
    const todayIn = collectedToday + cashConfirmedToday;
    const profitToday = Math.max(0, todayIn - expensesToday - salariesToday);

    return {
      totalFirstDepositsIn,
      totalWeeklyCollectedIn,
      totalCashConfirmedIn,
      totalIn,
      totalRefundsOut,
      totalSalariesOut,
      totalExpensesOut,
      totalOut,
      netBalance: totalIn - totalOut,
      collectedToday: todayIn,
      profitToday,
    };
  }

  // =========================================================================
  // 2. PORTAL STATUS & DIRECTORY (NO ENVIRONMENT VARIABLES REQUIRED)
  // =========================================================================
  app.get('/api/easybuy/staff/bootstrap-status', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      backfillMissingPersonalCodes();
      res.json({
        success: true,
        needsBootstrap: false,
        roster: opsState.staff.map((s) => ({
          staffCode: s.staffCode,
          name: s.name,
          email: s.email,
          role: s.role,
          roleTitle: EASYBUY_ROLE_META[s.role].title,
          route: EASYBUY_ROLE_META[s.role].route,
          status: s.status,
        })),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Status check failed.' });
    }
  });

  // Public / Applicant endpoint: Verify EasyBuy Staff Code against easybuy_staffs collection
  app.get('/api/easybuy/staff/verify-code/:code', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      backfillMissingPersonalCodes();

      const rawCode = String(req.params.code || '').trim().toUpperCase();
      if (!rawCode) {
        res.status(400).json({
          found: false,
          message: 'You must enter the Staff Code of the staff handling you.',
        });
        return;
      }

      const found = lookupEasyBuyStaffByCode(rawCode);
      if (!found) {
        res.status(404).json({
          found: false,
          message: 'Invalid Staff Code. Please ask your handling staff for their Staff Code.',
        });
        return;
      }

      res.json({
        found: true,
        staff: {
          id: found.id,
          staffCode: found.staffCode,
          personalCode: found.personalCode,
          name: found.name,
          role: found.role,
          roleTitle: found.roleTitle,
          phone: found.phone,
          branch: found.branch,
        },
      });
    } catch (err: any) {
      res.status(500).json({
        found: false,
        message: err?.message || 'Could not verify Staff Code right now.',
      });
    }
  });

  app.post('/api/easybuy/staff/bootstrap-claim', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      backfillMissingPersonalCodes();
      const anyHashSaved = opsState.staff.some((s) => Boolean(s.passwordHash));
      if (opsState.bootstrapped || anyHashSaved) {
        res.status(409).json({
          success: false,
          message: 'EasyBuy Staff Portal is ready. Please sign in normally with Staff Code, Email, and Password.',
        });
        return;
      }

      const password = String(req.body?.password || '').trim();
      if (password.length < 6 || password.length > 72) {
        res.status(400).json({
          success: false,
          message: 'Please choose an initial password between 6 and 72 characters.',
        });
        return;
      }

      // Hash with unique random salt per staff record
      for (const member of opsState.staff) {
        member.passwordHash = hashPasswordScrypt(password);
      }
      opsState.bootstrapped = true;

      const ceo = opsState.staff.find((s) => s.role === 'easybuy_ceo') || opsState.staff[0];
      ceo.lastActiveAt = new Date().toISOString();
      const token = signEasyBuyStaffToken({
        staffId: ceo.id,
        staffCode: ceo.staffCode,
        personalCode: ceo.personalCode,
        role: ceo.role,
        exp: Date.now() + TOKEN_TTL_MS,
      });

      appendActivityLog(
        {
          staffId: ceo.id,
          staffCode: ceo.staffCode,
          personalCode: ceo.personalCode,
          name: ceo.name,
          email: ceo.email,
          role: ceo.role,
          status: ceo.status,
        },
        'PORTAL_INITIALIZED',
        `${ceo.personalCode} (${ceo.name}) initialized EasyBuy Staff Portal with encrypted scrypt staff credentials.`
      );
      await saveOpsStateToPb(suToken, ceo.name);

      res.json({
        success: true,
        token,
        staff: toPublicStaff(ceo),
        dashboardRoute: EASYBUY_ROLE_META[ceo.role].route,
        message: 'EasyBuy Staff Portal initialized! You are signed in as EasyBuy CEO.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Bootstrap failed.' });
    }
  });

  // =========================================================================
  // 3. 3-FIELD STAFF LOGIN: POST /api/easybuy/staff/login (Code + Email + Password)
  // =========================================================================
  app.post('/api/easybuy/staff/login', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      backfillMissingPersonalCodes();

      const personalCodeInput = String(
        req.body?.personalCode || req.body?.code || req.body?.staffCode || ''
      )
        .trim()
        .toUpperCase();
      const emailInput = String(req.body?.email || req.body?.identifier || '')
        .trim()
        .toLowerCase();
      const password = String(req.body?.password || '').trim();

      if (!personalCodeInput || !emailInput || !password) {
        res.status(400).json({
          success: false,
          message: 'Please enter your Staff Code, Email, and Password.',
        });
        return;
      }

      // 1. Find staff by email (or phone/UID if entered in email box)
      const member = opsState.staff.find(
        (s) =>
          s.email.toLowerCase() === emailInput ||
          s.staffCode.toLowerCase() === emailInput ||
          (emailInput.replace(/\D/g, '').length >= 7 &&
            s.phone.replace(/\D/g, '') === emailInput.replace(/\D/g, ''))
      );

      // 2. Verify Personal Staff Code matches the EXACT SAME staff member
      if (!member || !member.personalCode || member.personalCode.toUpperCase() !== personalCodeInput) {
        res.status(401).json({
          success: false,
          code: 'INVALID_STAFF_CODE',
          message: 'Invalid Staff Code',
        });
        return;
      }

      // 3. Check Suspended Status
      if (member.status === 'suspended') {
        res.status(403).json({
          success: false,
          code: 'SUSPENDED',
          message: 'Account Suspended, Contact Admin',
        });
        return;
      }

      // 4. Verify Password (standard scrypt hash check for all staff including EasyBuy CEO)
      const matchesStoredHash = verifyPasswordScrypt(password, member.passwordHash);

      if (!matchesStoredHash) {
        res.status(401).json({
          success: false,
          code: 'WRONG_PASSWORD',
          message: 'Wrong Password',
        });
        return;
      }

      const loginIso = new Date().toISOString();
      member.lastLoginAt = loginIso;
      member.lastActiveAt = loginIso;
      const token = signEasyBuyStaffToken({
        staffId: member.id,
        staffCode: member.staffCode,
        personalCode: member.personalCode,
        role: member.role,
        exp: Date.now() + TOKEN_TTL_MS,
      });

      appendActivityLog(
        {
          staffId: member.id,
          staffCode: member.staffCode,
          personalCode: member.personalCode,
          name: member.name,
          email: member.email,
          role: member.role,
          status: member.status,
        },
        'STAFF_LOGIN',
        `${member.personalCode} (${member.name}) signed in to ${EASYBUY_ROLE_META[member.role].title} (${EASYBUY_ROLE_META[member.role].route})`
      );
      await saveOpsStateToPb(suToken, member.name);

      res.json({
        success: true,
        token,
        staff: toPublicStaff(member),
        dashboardRoute: EASYBUY_ROLE_META[member.role].route,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Login failed.' });
    }
  });

  app.get('/api/easybuy/staff/me', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res);
    if (!caller) return;
    const liveRec = opsState.staff.find((s) => s.id === caller.staffId)!;
    res.json({
      success: true,
      staff: toPublicStaff(liveRec),
      dashboardRoute: EASYBUY_ROLE_META[liveRec.role].route,
    });
  });

  app.post('/api/easybuy/staff/logout', async (req: Request, res: Response) => {
    const caller = resolveEasyBuyStaffFromRequest(req);
    if (caller) {
      const rec = opsState.staff.find((s) => s.id === caller.staffId);
      if (rec) {
        rec.lastActiveAt = null;
        appendActivityLog(caller, 'STAFF_LOGOUT', 'Signed out of EasyBuy Staff Portal.');
      }
    }
    res.json({ success: true });
  });

  // =========================================================================
  // 4. ROLE-SCOPED WORKSPACE SNAPSHOT: GET /api/easybuy/ops/workspace
  // =========================================================================
  app.get('/api/easybuy/ops/workspace', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      const caller = requireEasyBuyStaff(req, res);
      if (!caller) return;

      const [settings, applications, orders, unions, pbProductsRes] = await Promise.all([
        deps.fetchEasyBuySettingsFromPb(suToken),
        deps.fetchEasyBuyApplicationsFromPb(suToken),
        deps.fetchEasyBuyOrdersFromPb(suToken),
        deps.fetchAllEasyBuyUnionsFromPb(suToken),
        deps.fetchEasyBuyProductsFromPb(suToken, { includeHidden: true }),
      ]);
      const liveProducts = pbProductsRes.ok ? pbProductsRes.products : [];
      opsState.products = liveProducts;

      const companyWallet = computeCompanyWallet(applications, orders);
      const publicStaff = opsState.staff.map(toPublicStaff);
      const onlineCount = publicStaff.filter((s) => s.isOnline).length;
      const overdueOrders = orders.filter(
        (o) =>
          o.status !== 'completed' &&
          (o.status === 'overdue' || Number(o.daysOverdue || 0) > 0)
      );
      const pendingApps = applications.filter(
        (a) => a.status === 'pending' || a.status === 'pending_admin'
      );

      const myTasks =
        caller.role === 'easybuy_ceo' || caller.role === 'easybuy_manager'
          ? opsState.tasks
          : opsState.tasks.filter(
              (t) => t.assignedToStaffId === caller.staffId || t.assignedToRole === caller.role
            );

      const canSeeStaffList = [
        'easybuy_ceo',
        'easybuy_manager',
        'easybuy_finance',
        'easybuy_accountant',
      ].includes(caller.role);

      const canSeeMoney = [
        'easybuy_ceo',
        'easybuy_manager',
        'easybuy_finance',
        'easybuy_accountant',
      ].includes(caller.role);

      const canSeeApplications = [
        'easybuy_ceo',
        'easybuy_manager',
        'easybuy_loans',
        'easybuy_finance',
        'easybuy_support',
        'easybuy_accountant',
      ].includes(caller.role);

      const canSeeOrders = [
        'easybuy_ceo',
        'easybuy_manager',
        'easybuy_loans',
        'easybuy_finance',
        'easybuy_collection',
        'easybuy_support',
        'easybuy_delivery',
        'easybuy_agent',
        'easybuy_accountant',
        'easybuy_unions',
      ].includes(caller.role);

      const canSeeUnions = [
        'easybuy_ceo',
        'easybuy_manager',
        'easybuy_unions',
      ].includes(caller.role);

      const canSeeProducts = [
        'easybuy_ceo',
        'easybuy_manager',
        'easybuy_products',
        'easybuy_warehouse',
      ].includes(caller.role);

      // Enrich pending applications with live Main Balance & remaining limit for Loan Officers / Manager / CEO
      let enrichedApps = canSeeApplications ? applications : [];
      if (
        canSeeApplications &&
        ['easybuy_ceo', 'easybuy_manager', 'easybuy_loans'].includes(caller.role)
      ) {
        const balanceCache = new Map<string, { balance: number; txCount: number }>();
        enrichedApps = await Promise.all(
          applications.map(async (a) => {
            if (a.status !== 'pending' && a.status !== 'pending_admin') return a;
            const uid = String(a.userId || '');
            let bInfo = balanceCache.get(uid);
            if (!bInfo && uid) {
              const fetched = await deps.getServerUserMainBalance(uid, suToken);
              bInfo = { balance: fetched.balance, txCount: fetched.txCount };
              balanceCache.set(uid, bInfo);
            }
            const stars = deps.computeServerUserStars(bInfo?.txCount || 0).stars;
            const starRule = settings.starLimits?.find((s: any) => s.stars === stars);
            const maxLimit = starRule?.eligible ? Number(starRule.maxAmount || 0) : 0;
            const usedLimit = orders
              .filter(
                (o) =>
                  String(o.userId) === uid &&
                  o.status !== 'completed' &&
                  o.status !== 'repossessed'
              )
              .reduce((s, o) => s + Math.max(0, Number(o.remainingBalance ?? o.remainingAmount ?? 0)), 0);
            return {
              ...a,
              liveMainBalance: bInfo?.balance ?? 0,
              liveUserStars: stars,
              liveMaxLimit: maxLimit,
              liveUsedLimit: usedLimit,
              liveRemainingLimit: Math.max(0, maxLimit - usedLimit),
            };
          })
        );
      }

      res.json({
        success: true,
        me: toPublicStaff(opsState.staff.find((s) => s.id === caller.staffId)!),
        settings,
        kpis: {
          totalLoans: orders.length,
          activeLoans: orders.filter((o) => o.status === 'active').length,
          completedLoans: orders.filter((o) => o.status === 'completed').length,
          totalCollected: companyWallet.totalIn,
          totalOverdueCount: overdueOrders.length,
          totalOverdueAmount: overdueOrders.reduce(
            (s, o) => s + Number(o.remainingBalance ?? o.remainingAmount ?? 0),
            0
          ),
          totalPendingApps: pendingApps.length,
          totalProducts: liveProducts.length,
          lowStockProducts: liveProducts.filter((p) => Number(p.stock) < 5).length,
          totalUnions: unions.length,
          pendingUnions: unions.filter((u) => u.status === 'pending_admin').length,
          totalStaff: publicStaff.length,
          totalStaffOnline: onlineCount,
          pendingDeliveries: opsState.deliveries.filter((d) => d.status !== 'delivered').length,
          openTickets: opsState.tickets.filter((t) => t.status !== 'resolved').length,
        },
        staffList: canSeeStaffList ? publicStaff : [],
        companyWallet: canSeeMoney ? companyWallet : null,
        applications: enrichedApps,
        orders: canSeeOrders ? orders : [],
        unions: canSeeUnions ? unions : [],
        products: canSeeProducts ? liveProducts : [],
        tasks: myTasks,
        activityLogs:
          caller.role === 'easybuy_ceo' || caller.role === 'easybuy_manager'
            ? opsState.activityLogs.slice(0, 100)
            : [],
        dailyReports:
          caller.role === 'easybuy_ceo' || caller.role === 'easybuy_manager'
            ? opsState.dailyReports
            : [],
        cashCollections: [
          'easybuy_ceo',
          'easybuy_manager',
          'easybuy_finance',
          'easybuy_collection',
          'easybuy_agent',
          'easybuy_accountant',
        ].includes(caller.role)
          ? opsState.cashCollections
          : [],
        salaryPayments: canSeeMoney ? opsState.salaryPayments : [],
        expenses: canSeeMoney ? opsState.expenses : [],
        tickets: [
          'easybuy_ceo',
          'easybuy_manager',
          'easybuy_support',
          'easybuy_loans',
          'easybuy_finance',
        ].includes(caller.role)
          ? opsState.tickets
          : [],
        faqs: opsState.faqs,
        deliveries: ['easybuy_ceo', 'easybuy_manager', 'easybuy_delivery', 'easybuy_support'].includes(
          caller.role
        )
          ? opsState.deliveries
          : [],
        stockMovements: ['easybuy_ceo', 'easybuy_manager', 'easybuy_warehouse', 'easybuy_products'].includes(
          caller.role
        )
          ? opsState.stockMovements.slice(0, 100)
          : [],
        agentCustomers: ['easybuy_ceo', 'easybuy_manager', 'easybuy_agent'].includes(caller.role)
          ? caller.role === 'easybuy_agent'
            ? opsState.agentCustomers.filter((c) => c.registeredByStaffId === caller.staffId)
            : opsState.agentCustomers
          : [],
        blacklistRequests: ['easybuy_ceo', 'easybuy_manager', 'easybuy_collection'].includes(
          caller.role
        )
          ? opsState.blacklistRequests
          : [],
        blacklistedUserIds: opsState.blacklistedUserIds,
        collectionNotes: ['easybuy_ceo', 'easybuy_manager', 'easybuy_collection'].includes(
          caller.role
        )
          ? opsState.collectionNotes
          : [],
        unionMemberRequests: ['easybuy_ceo', 'easybuy_manager', 'easybuy_unions'].includes(
          caller.role
        )
          ? opsState.unionMemberRequests
          : [],
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err?.message || 'Workspace load failed.' });
    }
  });

  // =========================================================================
  // 5. EASYBUY STAFF MANAGEMENT (easybuy_staffs collection — CEO & Super Admin)
  // =========================================================================
  async function requireEasyBuyStaffManager(
    req: Request,
    res: Response
  ): Promise<EasyBuyStaffAuthContext | null> {
    const ebCaller = resolveEasyBuyStaffFromRequest(req);
    if (ebCaller) {
      if (ebCaller.role !== 'easybuy_ceo') {
        res.status(403).json({
          success: false,
          message: `Access Denied — You are ${EASYBUY_ROLE_META[ebCaller.role].shortTitle}, not EasyBuy CEO.`,
        });
        return null;
      }
      return ebCaller;
    }

    if (deps.resolveMainSuperAdminCaller) {
      const mainAdmin = await deps.resolveMainSuperAdminCaller(req);
      if (mainAdmin) {
        const ceoRec = opsState.staff.find((s) => s.role === 'easybuy_ceo');
        return {
          staffId: mainAdmin.staffId,
          staffCode: mainAdmin.staffCode || 'SUPER-ADMIN',
          personalCode: ceoRec?.personalCode || 'EB-CEO-001-4821',
          name: mainAdmin.staffName || 'Super Admin',
          email: '',
          role: 'easybuy_ceo',
          status: 'active',
        };
      }
    }

    res.status(401).json({
      success: false,
      requiresAuth: true,
      message: 'Super Admin or EasyBuy CEO authentication required to manage EasyBuy staff.',
    });
    return null;
  }

  function nextEasyBuyStaffCode(): string {
    let maxNum = 0;
    for (const s of opsState.staff) {
      const m = String(s.staffCode || '').match(/STAFF-EB-(\d+)/i);
      if (m && m[1]) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    return `STAFF-EB-${String(maxNum + 1).padStart(3, '0')}`;
  }

  function generateStrongStaffPassword(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$';
    const bytes = crypto.randomBytes(10);
    let out = 'EB-';
    for (let i = 0; i < bytes.length; i++) {
      out += chars[bytes[i] % chars.length];
    }
    return out;
  }

  app.get('/api/easybuy/staff/list', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    backfillMissingPersonalCodes();
    const caller = await requireEasyBuyStaffManager(req, res);
    if (!caller) return;

    res.json({
      success: true,
      collection: 'easybuy_staffs',
      items: opsState.staff.map(toPublicStaff),
      activityLogs: opsState.activityLogs,
    });
  });

  app.post('/api/easybuy/staff', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    backfillMissingPersonalCodes();
    const caller = await requireEasyBuyStaffManager(req, res);
    if (!caller) return;

    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const role = String(req.body?.role || '').trim() as EasyBuyStaffRole;
    const requestedPersonalCode = String(req.body?.personalCode || '')
      .trim()
      .toUpperCase();
    const salary = Math.max(0, Math.round(Number(req.body?.salary) || 0));
    const commissionNote = String(req.body?.commissionNote || '').trim().slice(0, 100);
    const branch = String(req.body?.branch || 'Jos Main').trim().slice(0, 60) || 'Jos Main';
    const rawPhoto = String(req.body?.photo || '').trim();
    const photo = rawPhoto && isSafeImageUrl(rawPhoto) ? rawPhoto : '';
    const status: 'active' | 'suspended' =
      req.body?.status === 'suspended' ? 'suspended' : 'active';
    const permissions = Array.isArray(req.body?.permissions)
      ? req.body.permissions.map((p: any) => String(p).trim()).filter(Boolean)
      : [...(EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE[role] || [])];
    const password = String(req.body?.password || '').trim();

    if (!name || !email || !VALID_ROLES.has(role)) {
      res.status(400).json({ success: false, message: 'Valid Name, Email, and EasyBuy Role are required.' });
      return;
    }
    if (!requestedPersonalCode) {
      res.status(400).json({ success: false, message: 'Unique Staff Code is required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
      return;
    }
    if (opsState.staff.some((s) => s.email.toLowerCase() === email)) {
      res.status(409).json({ success: false, message: 'An EasyBuy staff with this email already exists.' });
      return;
    }
    if (
      opsState.staff.some(
        (s) => (s.personalCode || '').trim().toUpperCase() === requestedPersonalCode
      )
    ) {
      res.status(409).json({ success: false, message: 'Code already exists, choose another' });
      return;
    }

    const staffCode = nextEasyBuyStaffCode();
    // SECURITY: All newly added staff are ALWAYS real staff (never demo), regardless of client body
    const newRec: InternalEasyBuyStaffRecord = {
      id: `ebstaff-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      staffCode,
      personalCode: requestedPersonalCode,
      name,
      email,
      phone,
      role,
      salary,
      commissionNote: commissionNote || undefined,
      branch,
      photo,
      permissions,
      status,
      is_demo: false,
      staff_type: 'real',
      passwordHash: hashPasswordScrypt(password),
      lastLoginAt: null,
      lastActiveAt: null,
      createdAt: new Date().toISOString(),
    };

    opsState.staff.push(newRec);
    opsState.bootstrapped = true;
    appendActivityLog(
      caller,
      'STAFF_ADDED',
      `${caller.personalCode} (${caller.name}) added ${name} [${requestedPersonalCode} / ${staffCode}] as ${EASYBUY_ROLE_META[role].title} [${branch}] — Salary ₦${salary.toLocaleString('en-NG')}`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      collection: 'easybuy_staffs',
      staff: toPublicStaff(newRec),
      message: 'EasyBuy Staff Added Successfully',
    });
  });

  app.patch('/api/easybuy/staff/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    backfillMissingPersonalCodes();
    const caller = await requireEasyBuyStaffManager(req, res);
    if (!caller) return;

    const target = opsState.staff.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ success: false, message: 'EasyBuy staff member not found.' });
      return;
    }

    const changes: string[] = [];
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      target.name = req.body.name.trim();
      changes.push(`name -> ${target.name}`);
    }
    if (typeof req.body?.phone === 'string' && req.body.phone.trim()) {
      target.phone = req.body.phone.trim();
      changes.push(`phone updated`);
    }
    if (typeof req.body?.email === 'string' && req.body.email.trim()) {
      const nextEmail = req.body.email.trim().toLowerCase();
      if (
        nextEmail !== target.email.toLowerCase() &&
        opsState.staff.some((s) => s.id !== target.id && s.email.toLowerCase() === nextEmail)
      ) {
        res.status(409).json({ success: false, message: 'Another EasyBuy staff already uses that email.' });
        return;
      }
      target.email = nextEmail;
      changes.push(`email -> ${nextEmail}`);
    }
    if (typeof req.body?.personalCode === 'string' && req.body.personalCode.trim()) {
      const nextCode = req.body.personalCode.trim().toUpperCase();
      if (
        nextCode !== (target.personalCode || '').toUpperCase() &&
        opsState.staff.some(
          (s) => s.id !== target.id && (s.personalCode || '').trim().toUpperCase() === nextCode
        )
      ) {
        res.status(409).json({ success: false, message: 'Code already exists, choose another' });
        return;
      }
      if (nextCode !== target.personalCode) {
        const oldCode = target.personalCode;
        target.personalCode = nextCode;
        target.lastActiveAt = null;
        changes.push(`code ${oldCode} -> ${nextCode}`);
      }
    }
    if (typeof req.body?.role === 'string' && VALID_ROLES.has(req.body.role as EasyBuyStaffRole)) {
      target.role = req.body.role as EasyBuyStaffRole;
      changes.push(`role -> ${EASYBUY_ROLE_META[target.role].shortTitle}`);
    }
    if (req.body?.salary !== undefined) {
      const nextSal = Math.max(0, Math.round(Number(req.body.salary) || 0));
      target.salary = nextSal;
      changes.push(`salary -> ₦${nextSal.toLocaleString('en-NG')}`);
    }
    if (req.body?.commissionNote !== undefined) {
      target.commissionNote = String(req.body.commissionNote || '').trim().slice(0, 100) || undefined;
    }
    if (typeof req.body?.branch === 'string' && req.body.branch.trim()) {
      target.branch = req.body.branch.trim().slice(0, 60);
      changes.push(`branch -> ${target.branch}`);
    }
    if (typeof req.body?.photo === 'string') {
      const rawPhoto = req.body.photo.trim();
      if (!rawPhoto) {
        target.photo = '';
      } else if (isSafeImageUrl(rawPhoto)) {
        target.photo = rawPhoto;
      }
    }
    if (Array.isArray(req.body?.permissions)) {
      const nextPerms = req.body.permissions.map((p: any) => String(p).trim()).filter(Boolean);
      target.permissions = nextPerms;
      changes.push(`permissions (${nextPerms.length})`);
    }
    if (req.body?.status === 'active' || req.body?.status === 'suspended') {
      if (target.id === caller.staffId && req.body.status === 'suspended') {
        res.status(400).json({ success: false, message: 'You cannot suspend your own account.' });
        return;
      }
      target.status = req.body.status;
      if (target.status === 'suspended') target.lastActiveAt = null;
      changes.push(`status -> ${target.status.toUpperCase()}`);
    }
    if (req.body?.newPassword) {
      const pw = String(req.body.newPassword).trim();
      if (pw.length < 6) {
        res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
        return;
      }
      target.passwordHash = hashPasswordScrypt(pw);
      changes.push('password updated');
    }

    appendActivityLog(
      caller,
      'STAFF_UPDATED',
      `${caller.personalCode} (${caller.name}) updated ${target.name} [${target.personalCode}]: ${changes.join(', ') || 'profile refreshed'}`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, staff: toPublicStaff(target), message: `${target.name} updated.` });
  });

  app.post('/api/easybuy/staff/:id/regenerate-code', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    backfillMissingPersonalCodes();
    const caller = await requireEasyBuyStaffManager(req, res);
    if (!caller) return;

    const target = opsState.staff.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ success: false, message: 'EasyBuy staff member not found.' });
      return;
    }

    const oldCode = target.personalCode || target.staffCode;
    const seqMatch = String(target.staffCode || '').match(/(\d+)$/);
    const seqNum = seqMatch ? parseInt(seqMatch[1], 10) : 1;
    const allCodes = opsState.staff.map((s) => s.personalCode || '');
    const nextCode = generateEasyBuyPersonalCode(target.role, seqNum, [...allCodes, oldCode]);

    target.personalCode = nextCode;
    target.lastActiveAt = null; // Immediately revoke previous active sessions using old code

    appendActivityLog(
      caller,
      'CODE_REGENERATED',
      `${caller.personalCode} (${caller.name}) regenerated Staff Code for ${target.name}: ${oldCode} -> ${nextCode} (old code disabled immediately).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      personalCode: nextCode,
      staff: toPublicStaff(target),
      message: `New Staff Code ${nextCode} generated for ${target.name}. Old code ${oldCode} is now invalid.`,
    });
  });

  app.post('/api/easybuy/staff/:id/reset-password', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = await requireEasyBuyStaffManager(req, res);
    if (!caller) return;

    const target = opsState.staff.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ success: false, message: 'EasyBuy staff member not found.' });
      return;
    }

    const requested = String(req.body?.newPassword || '').trim();
    const generatedPassword = requested.length >= 6 ? requested : generateStrongStaffPassword();
    target.passwordHash = hashPasswordScrypt(generatedPassword);
    opsState.bootstrapped = true;

    appendActivityLog(
      caller,
      'PASSWORD_RESET',
      `${caller.personalCode} (${caller.name}) reset password for ${target.name} (${target.personalCode}).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      generatedPassword,
      staff: toPublicStaff(target),
      message: `Password reset for ${target.name}.`,
    });
  });

  app.delete('/api/easybuy/staff/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = await requireEasyBuyStaffManager(req, res);
    if (!caller) return;

    const target = opsState.staff.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ success: false, message: 'Staff not found.' });
      return;
    }
    if (target.id === caller.staffId || target.role === 'easybuy_ceo') {
      res.status(400).json({ success: false, message: 'Cannot remove the EasyBuy CEO account.' });
      return;
    }
    opsState.staff = opsState.staff.filter((s) => s.id !== target.id);
    appendActivityLog(caller, 'STAFF_REMOVED', `Removed ${target.name} (${target.staffCode}).`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, message: `${target.name} removed.` });
  });

  // Strict Super Admin / EasyBuy CEO Demo-Only Impersonation: POST /api/easybuy/staff/admin/impersonate/:id
  app.post('/api/easybuy/staff/admin/impersonate/:id', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      backfillMissingPersonalCodes();

      // Strictly require Super Admin or non-impersonated EasyBuy CEO
      let adminActor: EasyBuyStaffAuthContext | null = null;
      const ebCaller = resolveEasyBuyStaffFromRequest(req);
      if (ebCaller) {
        if (ebCaller.role !== 'easybuy_ceo' || ebCaller.isDemoImpersonation) {
          res.status(403).json({
            success: false,
            code: 'FORBIDDEN',
            message: 'Only Super Admin or EasyBuy CEO can open DEMO staff accounts.',
          });
          return;
        }
        adminActor = ebCaller;
      } else if (deps.resolveMainSuperAdminCaller) {
        const mainAdmin = await deps.resolveMainSuperAdminCaller(req);
        if (
          mainAdmin &&
          (mainAdmin.isPbSuperAdmin ||
            mainAdmin.role === 'super_admin' ||
            mainAdmin.role === 'admin')
        ) {
          const ceoRec = opsState.staff.find((s) => s.role === 'easybuy_ceo');
          adminActor = {
            staffId: mainAdmin.staffId,
            staffCode: mainAdmin.staffCode || 'SUPER-ADMIN',
            personalCode: ceoRec?.personalCode || 'EB-CEO-001-4821',
            name: mainAdmin.staffName || 'Super Admin',
            email: '',
            role: 'easybuy_ceo',
            status: 'active',
          };
        } else if (mainAdmin) {
          res.status(403).json({
            success: false,
            code: 'FORBIDDEN',
            message: 'Only Super Admin or EasyBuy CEO can open DEMO staff accounts.',
          });
          return;
        }
      }

      if (!adminActor) {
        res.status(401).json({
          success: false,
          requiresAuth: true,
          message: 'Super Admin or EasyBuy CEO authentication required.',
        });
        return;
      }

      const targetId = String(req.params.id || '').trim();
      const target = opsState.staff.find((s) => s.id === targetId);
      if (!target) {
        res.status(404).json({ success: false, message: 'EasyBuy staff member not found.' });
        return;
      }

      // CRITICAL SECURITY GUARD: Strictly block impersonating REAL staff accounts
      if (target.is_demo !== true || target.staff_type !== 'demo') {
        res.status(403).json({
          success: false,
          code: 'REAL_STAFF_BLOCKED',
          message: 'Cannot impersonate real staff',
        });
        return;
      }

      if (target.status === 'suspended') {
        res.status(400).json({
          success: false,
          message: 'This DEMO account is suspended. Activate it first before opening.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const formattedTime = new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      target.lastLoginAt = nowIso;
      target.lastActiveAt = nowIso;

      const token = signEasyBuyStaffToken({
        staffId: target.id,
        staffCode: target.staffCode,
        personalCode: target.personalCode,
        role: target.role,
        exp: Date.now() + TOKEN_TTL_MS,
        isDemoImpersonation: true,
        impersonatedBy: adminActor.name,
      });

      appendActivityLog(
        adminActor,
        'DEMO_ACCOUNT_OPENED',
        `Admin opened DEMO account: ${target.name} (${target.personalCode}) at ${formattedTime}`
      );
      await saveOpsStateToPb(suToken, adminActor.name);

      res.json({
        success: true,
        token,
        staff: toPublicStaff(target),
        dashboardRoute: EASYBUY_ROLE_META[target.role].route,
        impersonation: {
          isDemoImpersonation: true,
          impersonatedBy: adminActor.name,
          openedAt: nowIso,
        },
        message: `Opened DEMO account: ${target.name}`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to open DEMO account.',
      });
    }
  });

  // One-way permanent conversion: DEMO -> REAL staff (cannot be undone)
  app.post('/api/easybuy/staff/:id/convert-to-real', async (req: Request, res: Response) => {
    try {
      const suToken = await deps.resolveServerPbSuperuserToken(req, false);
      await loadOpsStateFromPbIfNeeded(suToken);
      backfillMissingPersonalCodes();

      const caller = await requireEasyBuyStaffManager(req, res);
      if (!caller) return;
      if (caller.isDemoImpersonation) {
        res.status(403).json({
          success: false,
          message: 'Cannot convert staff accounts while viewing a DEMO session.',
        });
        return;
      }

      const target = opsState.staff.find((s) => s.id === req.params.id);
      if (!target) {
        res.status(404).json({ success: false, message: 'EasyBuy staff member not found.' });
        return;
      }

      if (target.is_demo !== true && target.staff_type === 'real') {
        res.json({
          success: true,
          staff: toPublicStaff(target),
          message: `${target.name} is already a Real staff account.`,
        });
        return;
      }

      target.is_demo = false;
      target.staff_type = 'real';
      target.lastActiveAt = null; // Invalidate any active demo impersonation session immediately

      appendActivityLog(
        caller,
        'CONVERTED_TO_REAL_STAFF',
        `${caller.name} permanently converted ${target.name} (${target.personalCode}) from DEMO to REAL staff (Open access disabled permanently).`
      );
      await saveOpsStateToPb(suToken, caller.name);

      res.json({
        success: true,
        staff: toPublicStaff(target),
        message: `${target.name} has been permanently converted to Real Staff. Open access is now disabled forever.`,
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        message: err?.message || 'Failed to convert staff account.',
      });
    }
  });

  // =========================================================================
  // 6. MANAGER & CEO TASKS + DAILY REPORTS
  // =========================================================================
  app.post('/api/easybuy/ops/tasks', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_ceo', 'easybuy_manager']);
    if (!caller) return;

    const title = String(req.body?.title || '').trim();
    const notes = String(req.body?.notes || '').trim();
    const assignedToStaffId = String(req.body?.assignedToStaffId || '').trim();
    const assignee = opsState.staff.find((s) => s.id === assignedToStaffId);
    if (!title || !assignee) {
      res.status(400).json({ success: false, message: 'Task title and target EasyBuy staff are required.' });
      return;
    }

    const task: EasyBuyStaffTask = {
      id: `task-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      title,
      notes,
      assignedToStaffId: assignee.id,
      assignedToName: assignee.name,
      assignedToRole: assignee.role,
      assignedByName: caller.name,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    opsState.tasks.unshift(task);
    appendActivityLog(caller, 'TASK_ASSIGNED', `Assigned "${title}" to ${assignee.name}`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, task, message: `Task assigned to ${assignee.name}.` });
  });

  app.patch('/api/easybuy/ops/tasks/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res);
    if (!caller) return;

    const task = opsState.tasks.find((t) => t.id === req.params.id);
    if (!task) {
      res.status(404).json({ success: false, message: 'Task not found.' });
      return;
    }
    const nextStatus = String(req.body?.status || 'completed');
    if (nextStatus === 'open' || nextStatus === 'in_progress' || nextStatus === 'completed') {
      task.status = nextStatus;
      if (nextStatus === 'completed') task.completedAt = new Date().toISOString();
    }
    appendActivityLog(caller, 'TASK_UPDATED', `Marked task "${task.title}" as ${task.status}`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, task });
  });

  app.post('/api/easybuy/ops/daily-reports', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const [applications, orders] = await Promise.all([
      deps.fetchEasyBuyApplicationsFromPb(suToken),
      deps.fetchEasyBuyOrdersFromPb(suToken),
    ]);
    const wallet = computeCompanyWallet(applications, orders);
    const highlights = String(req.body?.highlights || '').trim();
    if (!highlights) {
      res.status(400).json({ success: false, message: 'Please enter daily report summary notes.' });
      return;
    }

    const report: EasyBuyDailyReport = {
      id: `rep-${Date.now()}`,
      dateLabel: new Date().toISOString().slice(0, 10),
      submittedBy: caller.name,
      totalLoans: orders.length,
      totalCollected: wallet.collectedToday,
      totalOverdue: orders.filter((o) => o.status === 'overdue').length,
      totalPending: applications.filter((a) => a.status === 'pending' || a.status === 'pending_admin').length,
      highlights,
      createdAt: new Date().toISOString(),
    };
    opsState.dailyReports.unshift(report);
    appendActivityLog(caller, 'DAILY_REPORT_SENT', `Sent Daily EasyBuy Report (${report.dateLabel}) to CEO.`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, report, message: 'Daily EasyBuy Report sent to CEO!' });
  });

  // =========================================================================
  // 7. FINANCE OFFICER: REAL REFUNDS, CASH CONFIRMATIONS, SALARIES
  // =========================================================================
  app.post('/api/easybuy/ops/refunds/:appId/approve', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_finance', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const allApps = await deps.fetchEasyBuyApplicationsFromPb(suToken);
    const target = allApps.find((a) => a.id === req.params.appId || a.appCode === req.params.appId);
    if (!target) {
      res.status(404).json({ success: false, message: 'Application not found.' });
      return;
    }
    if (target.status !== 'rejected') {
      res.status(400).json({ success: false, message: 'Only rejected applications can be refunded.' });
      return;
    }
    if (target.refunded) {
      res.status(409).json({ success: false, message: 'Refund already processed for this application.' });
      return;
    }

    const refundAmount = Math.max(
      0,
      Math.round(Number(target.downPaymentAmount || target.downAmount || 0))
    );
    if (caller.role === 'easybuy_manager' && refundAmount > 100000) {
      res.status(403).json({
        success: false,
        message: 'General Manager can approve First Deposit refunds up to ₦100,000 only. Escalate to Finance/CEO.',
      });
      return;
    }

    const refCode = `EB-REF-${Date.now()}`;
    const mut = await deps.recordUserMainBalanceMutation(
      {
        userId: String(target.userId),
        userPhone: String(target.customerPhone || ''),
        type: 'refund',
        service: 'EasyBuy First Deposit Refund',
        details: `Refund approved by ${caller.personalCode} (${caller.name}) for ${target.productName}`,
        amount: refundAmount,
        reference: refCode,
      },
      suToken
    );

    if (!mut.ok) {
      res.status(500).json({ success: false, message: mut.error || 'Wallet refund failed.' });
      return;
    }

    const updatedApp = {
      ...target,
      refunded: true,
      refundTxRef: refCode,
    };
    await deps.persistEasyBuyApplicationToPb(updatedApp, false, suToken);
    appendActivityLog(
      caller,
      'REFUND_APPROVED',
      `${caller.personalCode} (${caller.name}) approved Refund ₦${refundAmount.toLocaleString('en-NG')} to ${target.userName} (Ref: ${refCode}).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      newMainBalance: mut.newBalance,
      message: `₦${refundAmount.toLocaleString('en-NG')} refunded to ${target.userName}'s EasyBuy Balance!`,
    });
  });

  app.post('/api/easybuy/ops/cash-collections', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, [
      'easybuy_collection',
      'easybuy_agent',
      'easybuy_ceo',
    ]);
    if (!caller) return;

    const orderId = String(req.body?.orderId || '').trim();
    const amount = Math.max(0, Math.round(Number(req.body?.amount) || 0));
    const paymentType =
      req.body?.paymentType === 'first_deposit' ? 'first_deposit' : 'weekly_payment';
    const receiptPhoto = String(req.body?.receiptPhoto || '').trim();
    const notes = String(req.body?.notes || '').trim();

    if (!orderId || amount <= 0) {
      res.status(400).json({ success: false, message: 'EasyBuy Order and valid cash amount are required.' });
      return;
    }
    if (receiptPhoto && !isSafeImageUrl(receiptPhoto)) {
      res.status(400).json({ success: false, message: 'Invalid receipt photo URL.' });
      return;
    }

    const orders = await deps.fetchEasyBuyOrdersFromPb(suToken);
    const order = orders.find((o) => o.id === orderId || o.orderCode === orderId);
    if (!order) {
      res.status(404).json({ success: false, message: 'Selected EasyBuy order not found.' });
      return;
    }

    const entry: EasyBuyCashCollection = {
      id: `cash-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      orderId: String(order.id),
      orderCode: String(order.orderCode || order.id),
      userId: String(order.userId || ''),
      userName: String(order.userName || order.customerName || 'Customer'),
      userUID: String(order.userUID || ''),
      paymentType,
      amount,
      receiptPhoto: receiptPhoto || undefined,
      notes: notes || undefined,
      collectedByStaffId: caller.staffId,
      collectedByName: caller.name,
      collectedByPersonalCode: caller.personalCode,
      collectedByRole: caller.role,
      status: 'pending_finance',
      createdAt: new Date().toISOString(),
    };

    opsState.cashCollections.unshift(entry);
    appendActivityLog(
      caller,
      'CASH_COLLECTED',
      `Collected By: ${caller.personalCode} (${caller.name}) — ₦${amount.toLocaleString('en-NG')} cash from ${entry.userName} (${entry.orderCode}) sent to Finance.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      collection: entry,
      message: 'Cash collection submitted! EasyBuy order will update immediately once Finance confirms.',
    });
  });

  app.post('/api/easybuy/ops/cash-collections/:id/confirm', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_finance', 'easybuy_ceo']);
    if (!caller) return;

    const entry = opsState.cashCollections.find((c) => c.id === req.params.id);
    if (!entry) {
      res.status(404).json({ success: false, message: 'Cash collection record not found.' });
      return;
    }
    if (entry.status !== 'pending_finance') {
      res.status(409).json({ success: false, message: `Already ${entry.status}.` });
      return;
    }

    const decision = String(req.body?.decision || 'confirm').toLowerCase();
    const nowIso = new Date().toISOString();

    if (decision === 'reject') {
      entry.status = 'rejected';
      entry.confirmedBy = caller.name;
      entry.confirmedAt = nowIso;
      entry.rejectionReason = String(req.body?.reason || 'Cash receipt not verified').trim();
      appendActivityLog(caller, 'CASH_REJECTED', `Rejected cash entry ${entry.id} (${entry.userName}).`);
      await saveOpsStateToPb(suToken, caller.name);
      res.json({ success: true, message: 'Cash collection entry rejected.' });
      return;
    }

    // Confirm cash -> actually update the live PocketBase EasyBuy order!
    const orders = await deps.fetchEasyBuyOrdersFromPb(suToken);
    const order = orders.find((o) => o.id === entry.orderId || o.orderCode === entry.orderCode);
    if (order && order.status !== 'completed') {
      const rem = Math.max(0, Number(order.remainingBalance ?? order.remainingAmount ?? 0));
      const newRem = Math.max(0, rem - entry.amount);
      const nextPaidWeeks = Math.min(
        Number(order.totalWeeks || 4),
        Number(order.paidWeeks || 0) + 1
      );
      const completed = newRem <= 0 || nextPaidWeeks >= Number(order.totalWeeks || 4);
      const schedule = Array.isArray(order.schedule) ? [...order.schedule] : [];
      const unpaidIdx = schedule.findIndex((s: any) => !s.paid);
      if (unpaidIdx >= 0) {
        schedule[unpaidIdx] = {
          ...schedule[unpaidIdx],
          paid: true,
          paidAt: nowIso,
          txRef: `CASH-${entry.id}`,
        };
      }
      const nextUnpaid = schedule.find((s: any) => !s.paid);
      const updatedOrder = {
        ...order,
        paidWeeks: nextPaidWeeks,
        totalPaid: Number(order.totalPaid ?? order.paidAmount ?? 0) + entry.amount,
        paidAmount: Number(order.totalPaid ?? order.paidAmount ?? 0) + entry.amount,
        remainingBalance: newRem,
        remainingAmount: newRem,
        status: completed ? 'completed' : 'active',
        nextDueDate: completed ? 'Completed' : nextUnpaid?.dueDate || order.nextDueDate,
        schedule,
      };
      await deps.persistEasyBuyOrderToPb(updatedOrder, false, suToken);
    }

    entry.status = 'confirmed';
    entry.confirmedBy = caller.name;
    entry.confirmedAt = nowIso;
    appendActivityLog(
      caller,
      'CASH_CONFIRMED',
      `Confirmed ₦${entry.amount.toLocaleString('en-NG')} cash from ${entry.collectedByName} for ${entry.userName} (${entry.orderCode}) — EasyBuy balance updated.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      message: `Cash ₦${entry.amount.toLocaleString('en-NG')} confirmed and EasyBuy order updated!`,
    });
  });

  app.post('/api/easybuy/ops/salaries/pay', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_finance', 'easybuy_ceo']);
    if (!caller) return;

    const staffId = String(req.body?.staffId || '').trim();
    const bonusAmount = Math.max(0, Math.round(Number(req.body?.bonusAmount) || 0));
    const monthLabel =
      String(req.body?.monthLabel || '').trim() ||
      new Date().toLocaleDateString('en-NG', { month: 'short', year: 'numeric' });
    const target = opsState.staff.find((s) => s.id === staffId);
    if (!target) {
      res.status(404).json({ success: false, message: 'EasyBuy staff member not found.' });
      return;
    }

    const totalPaid = Math.max(0, Number(target.salary || 0) + bonusAmount);
    const payout: EasyBuySalaryPayment = {
      id: `sal-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      staffId: target.id,
      staffCode: target.staffCode,
      staffName: target.name,
      role: target.role,
      monthLabel,
      amount: target.salary,
      bonusAmount,
      totalPaid,
      paidBy: caller.name,
      paidAt: new Date().toISOString(),
    };
    opsState.salaryPayments.unshift(payout);
    appendActivityLog(
      caller,
      'SALARY_PAID',
      `Paid ${target.name} (${target.staffCode}) ₦${totalPaid.toLocaleString('en-NG')} for ${monthLabel} from EasyBuy Wallet.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      payout,
      message: `Paid ₦${totalPaid.toLocaleString('en-NG')} salary to ${target.name}.`,
    });
  });

  // =========================================================================
  // 8. PRODUCT MANAGER & WAREHOUSE OFFICER (DIRECT POCKETBASE `easybuy_products`)
  // =========================================================================
  app.post('/api/easybuy/ops/products', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_products', 'easybuy_ceo']);
    if (!caller) return;

    const created = await deps.createEasyBuyProductInPb(req.body, null, suToken);
    if (!created.ok || !created.product) {
      res.status(created.status || 500).json({
        success: false,
        message: created.error || 'DB Save Failed: Could not save product to PocketBase.',
      });
      return;
    }

    const refreshed = await deps.fetchEasyBuyProductsFromPb(suToken, { includeHidden: true });
    const products = refreshed.ok ? refreshed.products : [created.product];
    opsState.products = products;

    appendActivityLog(
      caller,
      'PRODUCT_ADDED',
      `${caller.personalCode} (${caller.name}) added "${created.product.name}" (₦${Number(
        created.product.sellPrice || 0
      ).toLocaleString('en-NG')}, Stock: ${created.product.stock}, ID: ${created.product.id}).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.status(201).json({
      success: true,
      id: created.product.id,
      product: created.product,
      products,
      message: `"${created.product.name}" saved to PocketBase!`,
    });
  });

  app.patch('/api/easybuy/ops/products/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_products', 'easybuy_ceo']);
    if (!caller) return;

    const updated = await deps.updateEasyBuyProductInPb(String(req.params.id), req.body, null, suToken);
    if (!updated.ok || !updated.product) {
      res.status(updated.status || 500).json({
        success: false,
        message: updated.error || 'DB Save Failed: Could not update product in PocketBase.',
      });
      return;
    }

    const refreshed = await deps.fetchEasyBuyProductsFromPb(suToken, { includeHidden: true });
    const products = refreshed.ok ? refreshed.products : opsState.products;
    opsState.products = products;

    appendActivityLog(
      caller,
      'PRODUCT_UPDATED',
      `${caller.personalCode} (${caller.name}) updated "${updated.product.name}" (₦${Number(
        updated.product.sellPrice || 0
      ).toLocaleString('en-NG')}, Stock: ${updated.product.stock}, Visible: ${
        updated.product.isVisible ? 'YES' : 'HIDDEN'
      }).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      id: updated.product.id,
      product: updated.product,
      products,
      message: `"${updated.product.name}" updated in PocketBase.`,
    });
  });

  app.delete('/api/easybuy/ops/products/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_products', 'easybuy_ceo']);
    if (!caller) return;

    const deleted = await deps.deleteEasyBuyProductInPb(String(req.params.id), null, suToken);
    if (!deleted.ok) {
      res.status(deleted.status || 500).json({
        success: false,
        message: deleted.error || 'DB Delete Failed.',
      });
      return;
    }

    const refreshed = await deps.fetchEasyBuyProductsFromPb(suToken, { includeHidden: true });
    const products = refreshed.ok ? refreshed.products : [];
    opsState.products = products;

    appendActivityLog(
      caller,
      'PRODUCT_DELETED',
      `${caller.personalCode} (${caller.name}) deleted EasyBuy product ID ${req.params.id}.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, products, message: 'Product removed from PocketBase.' });
  });

  app.post('/api/easybuy/ops/warehouse/stock', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, [
      'easybuy_warehouse',
      'easybuy_products',
      'easybuy_ceo',
    ]);
    if (!caller) return;

    const productId = String(req.body?.productId || '').trim();
    const type = String(req.body?.type || 'stock_in');
    const qty = Math.max(0, Math.round(Number(req.body?.quantity) || 0));
    const physicalMatchesApp = req.body?.physicalMatchesApp !== false;
    const notes = String(req.body?.notes || '').trim();

    const currentRes = await deps.fetchEasyBuyProductsFromPb(suToken, { includeHidden: true });
    const prod = (currentRes.products || []).find((p: any) => String(p.id) === productId);
    if (!prod) {
      res.status(404).json({ success: false, message: 'Product not found in PocketBase easybuy_products.' });
      return;
    }

    const prevStock = Number(prod.stock || 0);
    let nextStock = prevStock;
    if (type === 'stock_in') {
      nextStock = prevStock + qty;
    } else if (type === 'stock_out') {
      nextStock = Math.max(0, prevStock - qty);
    } else if (type === 'audit_adjust') {
      nextStock = qty;
    }

    const updated = await deps.updateEasyBuyProductInPb(
      String(prod.id),
      { stock_quantity: nextStock },
      null,
      suToken
    );
    if (!updated.ok || !updated.product) {
      res.status(updated.status || 500).json({
        success: false,
        message: updated.error || 'DB Save Failed: Could not update warehouse stock in PocketBase.',
      });
      return;
    }

    const movement: EasyBuyStockMovement = {
      id: `stk-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      productId: updated.product.id,
      productName: updated.product.name,
      type: type === 'stock_out' ? 'stock_out' : type === 'audit_adjust' ? 'audit_adjust' : 'stock_in',
      quantity: qty,
      previousStock: prevStock,
      newStock: nextStock,
      physicalMatchesApp,
      notes: notes || undefined,
      recordedBy: `${caller.personalCode} (${caller.name})`,
      createdAt: new Date().toISOString(),
    };

    opsState.stockMovements.unshift(movement);
    appendActivityLog(
      caller,
      `WAREHOUSE_${movement.type.toUpperCase()}`,
      `${updated.product.name}: ${prevStock} -> ${nextStock} (${movement.type}, Physical Match: ${physicalMatchesApp ? 'YES' : 'NO'})`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      movement,
      product: updated.product,
      message: `Warehouse updated in PocketBase: ${updated.product.name} stock is now ${nextStock}.`,
    });
  });

  // =========================================================================
  // 9. UNION MANAGER: CLOSE / SUSPEND UNION, DUE RULE, MEMBER REQUESTS
  // =========================================================================
  app.post('/api/easybuy/ops/unions/:id/status', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_unions', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const unions = await deps.fetchAllEasyBuyUnionsFromPb(suToken);
    const target = unions.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ success: false, message: 'Union not found.' });
      return;
    }

    const nextStatus = String(req.body?.status || '').toLowerCase();
    const reason = String(req.body?.reason || '').trim();
    if (!['active', 'closed', 'rejected'].includes(nextStatus)) {
      res.status(400).json({ success: false, message: 'Status must be active, closed, or rejected.' });
      return;
    }

    const updated = {
      ...target,
      status: nextStatus,
      rejectionReason: reason || target.rejectionReason,
      reviewedBy: caller.name,
      reviewedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await deps.persistEasyBuyUnionToPb(updated, false, suToken);
    appendActivityLog(
      caller,
      'UNION_STATUS_CHANGED',
      `Set Union "${target.name}" status to ${nextStatus.toUpperCase()}${reason ? ` (${reason})` : ''}`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, union: updated, message: `Union "${target.name}" marked ${nextStatus.toUpperCase()}.` });
  });

  app.post('/api/easybuy/ops/unions/due-rule', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_unions', 'easybuy_ceo']);
    if (!caller) return;

    const graceHours = Math.max(0, Math.min(72, Math.round(Number(req.body?.overdueGraceHours) ?? 2)));
    const existing = await deps.fetchEasyBuySettingsFromPb(suToken);
    const saved = await deps.persistEasyBuySettings(
      { ...existing, overdueGraceHours: graceHours },
      caller.name,
      suToken
    );
    appendActivityLog(
      caller,
      'UNION_DUE_RULE_UPDATED',
      `Updated Weekly Due Grace Period to ${graceHours} hour(s) (Weekly Due = 7 days from Approval Date).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      settings: saved,
      message: `Weekly Due rule updated: 7 days from approval + ${graceHours}h grace period.`,
    });
  });

  // =========================================================================
  // 10. COLLECTION OFFICER: CONTACT LOGS & BLACKLIST (>14 DAYS)
  // =========================================================================
  app.post('/api/easybuy/ops/collection/contact', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, [
      'easybuy_collection',
      'easybuy_finance',
      'easybuy_manager',
      'easybuy_ceo',
    ]);
    if (!caller) return;

    const orderId = String(req.body?.orderId || '').trim();
    const orderCode = String(req.body?.orderCode || orderId).trim();
    const userName = String(req.body?.userName || '').trim();
    const userPhone = String(req.body?.userPhone || '').trim();
    const actionType =
      req.body?.actionType === 'called'
        ? 'called'
        : req.body?.actionType === 'marked_contacted'
        ? 'marked_contacted'
        : 'reminder_sent';
    const note = String(req.body?.note || '').trim() || 'Payment reminder sent';

    const rec: EasyBuyCollectionNote = {
      id: `cn-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      orderId,
      orderCode,
      userName,
      userPhone,
      actionType,
      note,
      officerName: caller.name,
      createdAt: new Date().toISOString(),
    };
    opsState.collectionNotes.unshift(rec);
    appendActivityLog(
      caller,
      'COLLECTION_CONTACT',
      `${actionType.toUpperCase()} for ${userName} (${orderCode}): "${note}"`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, record: rec, message: `Recorded ${actionType.replace('_', ' ')} for ${userName}.` });
  });

  app.post('/api/easybuy/ops/blacklist', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_collection', 'easybuy_ceo']);
    if (!caller) return;

    const userId = String(req.body?.userId || '').trim();
    const userName = String(req.body?.userName || '').trim();
    const userUID = String(req.body?.userUID || '').trim();
    const userPhone = String(req.body?.userPhone || '').trim();
    const orderCode = String(req.body?.orderCode || '').trim();
    const daysOverdue = Math.max(0, Math.round(Number(req.body?.daysOverdue) || 0));
    const amountOwed = Math.max(0, Math.round(Number(req.body?.amountOwed) || 0));
    const reason = String(req.body?.reason || `Overdue ${daysOverdue} days without payment`).trim();

    if (!userId || !userName) {
      res.status(400).json({ success: false, message: 'User details are required to recommend Blacklist.' });
      return;
    }

    const reqItem: EasyBuyBlacklistRequest = {
      id: `blk-${Date.now()}`,
      userId,
      userName,
      userUID,
      userPhone,
      orderCode,
      daysOverdue,
      amountOwed,
      reason,
      recommendedBy: caller.name,
      status: 'pending_manager',
      createdAt: new Date().toISOString(),
    };
    opsState.blacklistRequests.unshift(reqItem);
    appendActivityLog(
      caller,
      'BLACKLIST_RECOMMENDED',
      `Recommended Blacklist for ${userName} (${userUID}, ${daysOverdue}d overdue, ₦${amountOwed.toLocaleString('en-NG')}).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      request: reqItem,
      message: `Blacklist recommendation sent to General Manager for ${userName}.`,
    });
  });

  app.post('/api/easybuy/ops/blacklist/:id/review', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const item = opsState.blacklistRequests.find((b) => b.id === req.params.id);
    if (!item) {
      res.status(404).json({ success: false, message: 'Blacklist request not found.' });
      return;
    }

    const decision = String(req.body?.decision || '').toLowerCase();
    item.status = decision === 'approve' ? 'approved' : 'rejected';
    item.reviewedBy = caller.name;
    item.reviewedAt = new Date().toISOString();

    if (item.status === 'approved') {
      if (!opsState.blacklistedUserIds.includes(item.userId)) {
        opsState.blacklistedUserIds.push(item.userId);
      }
      // Drop user stars to 1 in PocketBase users collection
      if (suToken && item.userId) {
        await fetch(
          `${deps.pocketbaseUpstream}/api/collections/users/records/${encodeURIComponent(item.userId)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${suToken}`,
            },
            body: JSON.stringify({ stars: 1, star_level: 'BEGINNER' }),
          }
        ).catch(() => {});
      }
    }

    appendActivityLog(
      caller,
      `BLACKLIST_${item.status.toUpperCase()}`,
      `${item.status === 'approved' ? 'Blacklisted' : 'Rejected blacklist for'} ${item.userName} (${item.userUID}).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      request: item,
      message:
        item.status === 'approved'
          ? `${item.userName} is now Blacklisted (Stars dropped to 1, blocked from new EasyBuy orders).`
          : `Blacklist request rejected for ${item.userName}.`,
    });
  });

  // =========================================================================
  // 11. CUSTOMER SUPPORT: EASYBUY TICKETS & FAQS
  // =========================================================================
  app.post('/api/easybuy/ops/tickets', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_support', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const userName = String(req.body?.userName || '').trim();
    const userUID = String(req.body?.userUID || '').trim();
    const userPhone = String(req.body?.userPhone || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const category = String(req.body?.category || 'other') as EasyBuySupportTicket['category'];
    const initialMsg = String(req.body?.message || subject).trim();

    if (!userName || !subject) {
      res.status(400).json({ success: false, message: 'Customer name and complaint subject are required.' });
      return;
    }

    const now = new Date().toISOString();
    const ticket: EasyBuySupportTicket = {
      id: `tkt-${Date.now()}`,
      ticketCode: `EBT-${1000 + opsState.tickets.length + 1}`,
      userName,
      userUID,
      userPhone,
      subject,
      category,
      status: 'open',
      messages: [
        {
          id: `msg-${Date.now()}`,
          senderName: userName,
          senderType: 'user',
          message: initialMsg,
          createdAt: now,
        },
      ],
      assignedTo: caller.name,
      createdAt: now,
      updatedAt: now,
    };
    opsState.tickets.unshift(ticket);
    appendActivityLog(caller, 'TICKET_CREATED', `Logged EasyBuy ticket ${ticket.ticketCode} for ${userName}.`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, ticket, message: `Ticket ${ticket.ticketCode} created.` });
  });

  app.patch('/api/easybuy/ops/tickets/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, [
      'easybuy_support',
      'easybuy_loans',
      'easybuy_finance',
      'easybuy_manager',
      'easybuy_ceo',
    ]);
    if (!caller) return;

    const ticket = opsState.tickets.find((t) => t.id === req.params.id);
    if (!ticket) {
      res.status(404).json({ success: false, message: 'Ticket not found.' });
      return;
    }

    const reply = String(req.body?.reply || '').trim();
    const status = req.body?.status;
    const now = new Date().toISOString();

    if (reply) {
      ticket.messages.push({
        id: `msg-${Date.now()}`,
        senderName: `${caller.name} (${EASYBUY_ROLE_META[caller.role].shortTitle})`,
        senderType: 'staff',
        message: reply,
        createdAt: now,
      });
    }
    if (['open', 'escalated_loans', 'escalated_finance', 'resolved'].includes(status)) {
      ticket.status = status;
    }
    ticket.updatedAt = now;
    appendActivityLog(caller, 'TICKET_UPDATED', `Updated ticket ${ticket.ticketCode} -> ${ticket.status}`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, ticket, message: `Ticket ${ticket.ticketCode} updated.` });
  });

  app.post('/api/easybuy/ops/faqs', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_support', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const question = String(req.body?.question || '').trim();
    const answer = String(req.body?.answer || '').trim();
    const language = req.body?.language === 'English' ? 'English' : 'Hausa';
    if (!question || !answer) {
      res.status(400).json({ success: false, message: 'Question and Answer are required.' });
      return;
    }

    const faq: EasyBuyFaqItem = {
      id: `faq-${Date.now()}`,
      question,
      answer,
      language,
      updatedBy: caller.name,
      updatedAt: new Date().toISOString(),
    };
    opsState.faqs.unshift(faq);
    appendActivityLog(caller, 'FAQ_ADDED', `Published EasyBuy FAQ: "${question}"`);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, faq, message: 'EasyBuy FAQ published!' });
  });

  app.delete('/api/easybuy/ops/faqs/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_support', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    opsState.faqs = opsState.faqs.filter((f) => f.id !== req.params.id);
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true });
  });

  // =========================================================================
  // 12. DELIVERY OFFICER: PICKED, DELIVERED + PROOF PHOTO, ASSIGN RIDER
  // =========================================================================
  app.patch('/api/easybuy/ops/deliveries/:id', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_delivery', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const del = opsState.deliveries.find((d) => d.id === req.params.id);
    if (!del) {
      res.status(404).json({ success: false, message: 'Delivery task not found.' });
      return;
    }

    const now = new Date().toISOString();
    if (req.body?.riderName !== undefined) del.riderName = String(req.body.riderName).trim();
    if (req.body?.riderPhone !== undefined) del.riderPhone = String(req.body.riderPhone).trim();
    if (req.body?.proofPhoto) {
      const photo = String(req.body.proofPhoto).trim();
      if (!isSafeImageUrl(photo)) {
        res.status(400).json({ success: false, message: 'Invalid delivery proof photo URL.' });
        return;
      }
      del.proofPhoto = photo;
    }
    if (req.body?.status === 'picked') {
      del.status = 'picked';
      del.pickedAt = now;
    } else if (req.body?.status === 'delivered') {
      del.status = 'delivered';
      del.deliveredAt = now;
      del.deliveredByCode = caller.personalCode;
      del.deliveredByName = caller.name;
    }
    del.updatedBy = `${caller.personalCode} (${caller.name})`;

    appendActivityLog(
      caller,
      `DELIVERY_${del.status.toUpperCase()}`,
      `Delivered By: ${caller.personalCode} (${caller.name}) — Order ${del.orderCode} (${del.userName}) marked ${del.status.toUpperCase()}${del.riderName ? ` via rider ${del.riderName}` : ''}.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      delivery: del,
      message:
        del.status === 'delivered'
          ? `Delivered by ${caller.personalCode} (${caller.name})! ₦${del.deliveryBonus} delivery bonus credited.`
          : `Delivery ${del.orderCode} updated.`,
    });
  });

  // =========================================================================
  // 13. FIELD AGENT: REGISTER EASYBUY USER + KYC + COMMISSION
  // =========================================================================
  app.post('/api/easybuy/ops/agent/customers', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_agent', 'easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const nin = String(req.body?.nin || '').trim();
    const address = String(req.body?.address || '').trim();
    if (!fullName || !phone || nin.length < 10) {
      res.status(400).json({
        success: false,
        message: 'Full Name, Phone Number, and valid 11-digit NIN are required for KYC.',
      });
      return;
    }

    const digits = phone.replace(/\D/g, '');
    const uid = `NAZ-${digits.slice(-6) || Math.floor(100000 + Math.random() * 899999)}`;
    const customer: EasyBuyAgentCustomer = {
      id: `ag-u-${Date.now()}`,
      fullName,
      phone,
      uid,
      nin,
      address,
      kycStatus: 'verified',
      stars: 1,
      activeLoanCount: 0,
      completedLoanCount: 0,
      commissionEarned: 0,
      registeredByStaffId: caller.staffId,
      registeredByName: caller.name,
      createdAt: new Date().toISOString(),
    };

    opsState.agentCustomers.unshift(customer);
    appendActivityLog(
      caller,
      'AGENT_USER_REGISTERED',
      `Registered EasyBuy customer ${fullName} (${uid}) with KYC verified.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      customer,
      message: `Registered ${fullName} (${uid}) with KYC verified!`,
    });
  });

  // =========================================================================
  // 14. ACCOUNTANT: EASYBUY EXPENSES -> MANAGER APPROVAL
  // =========================================================================
  app.post('/api/easybuy/ops/expenses', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_accountant', 'easybuy_finance', 'easybuy_ceo']);
    if (!caller) return;

    const title = String(req.body?.title || '').trim();
    const category = String(req.body?.category || 'Inventory Purchase').trim();
    const amount = Math.max(0, Math.round(Number(req.body?.amount) || 0));
    const receiptPhoto = String(req.body?.receiptPhoto || '').trim();
    const notes = String(req.body?.notes || '').trim();

    if (!title || amount <= 0) {
      res.status(400).json({ success: false, message: 'Expense description and valid amount are required.' });
      return;
    }
    if (receiptPhoto && !isSafeImageUrl(receiptPhoto)) {
      res.status(400).json({ success: false, message: 'Invalid receipt photo URL.' });
      return;
    }

    const expense: EasyBuyExpense = {
      id: `exp-${Date.now()}`,
      title,
      category,
      amount,
      receiptPhoto: receiptPhoto || undefined,
      notes: notes || undefined,
      submittedByStaffId: caller.staffId,
      submittedByName: caller.name,
      status: caller.role === 'easybuy_ceo' ? 'approved' : 'pending_manager',
      reviewedBy: caller.role === 'easybuy_ceo' ? caller.name : undefined,
      reviewedAt: caller.role === 'easybuy_ceo' ? new Date().toISOString() : undefined,
      createdAt: new Date().toISOString(),
    };
    opsState.expenses.unshift(expense);
    appendActivityLog(
      caller,
      'EXPENSE_LOGGED',
      `Logged EasyBuy expense "${title}" (₦${amount.toLocaleString('en-NG')}) — ${expense.status}.`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({
      success: true,
      expense,
      message:
        expense.status === 'approved'
          ? 'Expense logged and approved.'
          : 'Expense submitted to General Manager for approval.',
    });
  });

  app.post('/api/easybuy/ops/expenses/:id/review', async (req: Request, res: Response) => {
    const suToken = await deps.resolveServerPbSuperuserToken(req, false);
    await loadOpsStateFromPbIfNeeded(suToken);
    const caller = requireEasyBuyStaff(req, res, ['easybuy_manager', 'easybuy_ceo']);
    if (!caller) return;

    const exp = opsState.expenses.find((e) => e.id === req.params.id);
    if (!exp) {
      res.status(404).json({ success: false, message: 'Expense not found.' });
      return;
    }
    const decision = String(req.body?.decision || '').toLowerCase();
    exp.status = decision === 'approve' ? 'approved' : 'rejected';
    exp.reviewedBy = caller.name;
    exp.reviewedAt = new Date().toISOString();
    if (exp.status === 'rejected') {
      exp.rejectionReason = String(req.body?.reason || 'Not approved').trim();
    }
    appendActivityLog(
      caller,
      `EXPENSE_${exp.status.toUpperCase()}`,
      `${exp.status === 'approved' ? 'Approved' : 'Rejected'} expense "${exp.title}" (₦${exp.amount.toLocaleString('en-NG')}).`
    );
    await saveOpsStateToPb(suToken, caller.name);
    res.json({ success: true, expense: exp, message: `Expense ${exp.status}.` });
  });
}
