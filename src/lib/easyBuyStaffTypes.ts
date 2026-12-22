export type EasyBuyStaffRole =
  | 'easybuy_ceo'
  | 'easybuy_manager'
  | 'easybuy_finance'
  | 'easybuy_products'
  | 'easybuy_loans'
  | 'easybuy_unions'
  | 'easybuy_collection'
  | 'easybuy_support'
  | 'easybuy_delivery'
  | 'easybuy_warehouse'
  | 'easybuy_agent'
  | 'easybuy_accountant';

export interface EasyBuyRoleMeta {
  role: EasyBuyStaffRole;
  title: string;
  shortTitle: string;
  route: string;
  department: string;
  accent: string;
  summary: string;
  cannotDo: string[];
}

export const EASYBUY_ROLE_META: Record<EasyBuyStaffRole, EasyBuyRoleMeta> = {
  easybuy_ceo: {
    role: 'easybuy_ceo',
    title: 'EasyBuy CEO (Super Admin)',
    shortTitle: 'CEO',
    route: '/easybuy-ceo',
    department: 'Executive',
    accent: 'from-amber-500 to-purple-600',
    summary: 'Full EasyBuy oversight, staff & salary control, EasyBuy Settings, installment orders > ₦250,000, Activity Log & Daily Reports.',
    cannotDo: ['Scoped strictly to EasyBuy operations (isolated from Naznet Market & Naznet Paystack Wallet)'],
  },
  easybuy_manager: {
    role: 'easybuy_manager',
    title: 'EasyBuy General Manager',
    shortTitle: 'General Manager',
    route: '/easybuy-manager',
    department: 'Management',
    accent: 'from-purple-600 to-indigo-600',
    summary: 'Daily staff tasking, installment orders & refunds up to ₦100,000, Group Buy approvals/closures, Expense & Blacklist approvals.',
    cannotDo: ['Add/remove staff', 'Change staff salaries', 'Modify EasyBuy Settings', 'Delete users'],
  },
  easybuy_finance: {
    role: 'easybuy_finance',
    title: 'EasyBuy Finance Officer',
    shortTitle: 'Finance Officer',
    route: '/easybuy-finance',
    department: 'Finance',
    accent: 'from-emerald-600 to-teal-600',
    summary: '20% Down Payments, Weekly Collections, Overdue Reminders, Approved Refunds to EasyBuy Balance, Cash Confirmations, Salaries & EasyBuy Wallet.',
    cannotDo: ['Approve EasyBuy orders', 'Add/edit products', 'View Naznet Market orders'],
  },
  easybuy_products: {
    role: 'easybuy_products',
    title: 'EasyBuy Product Manager',
    shortTitle: 'Product Manager',
    route: '/easybuy-products',
    department: 'Catalog',
    accent: 'from-fuchsia-600 to-purple-600',
    summary: 'Add/Edit/Delete EasyBuy products (up to 5 photos), star tier & pricing, low-stock alerts (<5), Show/Hide visibility.',
    cannotDo: ['Approve EasyBuy orders', 'Touch money or refunds', 'Manage groups'],
  },
  easybuy_loans: {
    role: 'easybuy_loans',
    title: 'EasyBuy Approval Officer',
    shortTitle: 'Approval Officer',
    route: '/easybuy-loans',
    department: 'Goods Credit & Approvals',
    accent: 'from-indigo-600 to-blue-600',
    summary: 'Verify Star tier, Goods Credit & EasyBuy Balance (Monnify); approve installment orders (deducts 20% Down Payment & issues Receipt) or reject with reason.',
    cannotDo: ['Add products', 'Touch company wallet', 'Pay salaries', 'Approve EasyBuy orders above ₦250,000'],
  },
  easybuy_unions: {
    role: 'easybuy_unions',
    title: 'EasyBuy Group Buy Manager',
    shortTitle: 'Group Manager',
    route: '/easybuy-unions',
    department: 'Group Buy',
    accent: 'from-violet-600 to-purple-600',
    summary: 'Approve new Group Buy circles, inspect Group Leader Dashboards, review Add-Member UID requests, Close/Suspend groups & set Weekly Due Grace Period.',
    cannotDo: ['Approve individual EasyBuy orders', 'Touch money or wallet'],
  },
  easybuy_collection: {
    role: 'easybuy_collection',
    title: 'EasyBuy Collection / Recovery Officer',
    shortTitle: 'Collection Officer',
    route: '/easybuy-collection',
    department: 'Collections',
    accent: 'from-rose-600 to-orange-600',
    summary: 'Track overdue buyers (individual due dates), call/remind/log promises, monitor Auto-Deduct, submit cash collections to Finance & recommend Blacklist (>14d).',
    cannotDo: ['Approve EasyBuy orders', 'Add products', 'Touch user wallet directly'],
  },
  easybuy_support: {
    role: 'easybuy_support',
    title: 'EasyBuy Customer Support',
    shortTitle: 'Customer Support',
    route: '/easybuy-support',
    department: 'Support',
    accent: 'from-cyan-600 to-blue-600',
    summary: 'Handle EasyBuy-only tickets (deposit, approval, receipt complaints), reply/resolve/escalate to Approval Officer or Finance, manage EasyBuy FAQs.',
    cannotDo: ['Approve EasyBuy orders', 'Touch money', 'Add products'],
  },
  easybuy_delivery: {
    role: 'easybuy_delivery',
    title: 'EasyBuy Delivery Officer',
    shortTitle: 'Delivery Officer',
    route: '/easybuy-delivery',
    department: 'Logistics',
    accent: 'from-amber-600 to-orange-600',
    summary: 'Dispatch approved EasyBuy orders, mark Picked/Delivered with proof photo, assign riders & track ₦500 per-delivery bonus.',
    cannotDo: ['Approve EasyBuy orders', 'Touch money'],
  },
  easybuy_warehouse: {
    role: 'easybuy_warehouse',
    title: 'EasyBuy Warehouse Officer',
    shortTitle: 'Warehouse Officer',
    route: '/easybuy-warehouse',
    department: 'Warehouse',
    accent: 'from-slate-600 to-indigo-600',
    summary: 'Log Stock In arrivals (notifies Product Manager), reconcile Stock Out on approved orders, audit physical vs app stock & flag Low Stock (<5).',
    cannotDo: ['Approve EasyBuy orders', 'Sell products or set prices'],
  },
  easybuy_agent: {
    role: 'easybuy_agent',
    title: 'EasyBuy Field Agent',
    shortTitle: 'Field Agent',
    route: '/easybuy-agent',
    department: 'Field Growth',
    accent: 'from-teal-600 to-emerald-600',
    summary: 'Register new EasyBuy users with KYC, monitor referred buyers (view-only), earn ₦500 per completed EasyBuy & submit cash collections to Finance.',
    cannotDo: ['Approve EasyBuy orders', 'Touch wallet directly'],
  },
  easybuy_accountant: {
    role: 'easybuy_accountant',
    title: 'EasyBuy Accountant',
    shortTitle: 'Accountant',
    route: '/easybuy-accountant',
    department: 'Accounting',
    accent: 'from-blue-600 to-indigo-700',
    summary: 'Automated Daily EasyBuy Financial Report, date-filtered EasyBuy Ledger with CSV/PDF export & Expense logging with receipt photo for Manager approval.',
    cannotDo: ['Approve EasyBuy orders', 'Touch wallet directly'],
  },
};

export const EASYBUY_ROUTE_TO_ROLE: Record<string, EasyBuyStaffRole> = {
  '/easybuy-ceo': 'easybuy_ceo',
  '/easybuy-manager': 'easybuy_manager',
  '/easybuy-finance': 'easybuy_finance',
  '/easybuy-products': 'easybuy_products',
  '/easybuy-loans': 'easybuy_loans',
  '/easybuy-unions': 'easybuy_unions',
  '/easybuy-collection': 'easybuy_collection',
  '/easybuy-support': 'easybuy_support',
  '/easybuy-delivery': 'easybuy_delivery',
  '/easybuy-warehouse': 'easybuy_warehouse',
  '/easybuy-agent': 'easybuy_agent',
  '/easybuy-accountant': 'easybuy_accountant',
};

export function getRoleFromEasyBuyPath(pathname: string): EasyBuyStaffRole | null {
  const normalized = pathname.toLowerCase().replace(/\/+$/, '');
  return EASYBUY_ROUTE_TO_ROLE[normalized] || null;
}

export const EASYBUY_ROLE_SHORT_CODES: Record<EasyBuyStaffRole, string> = {
  easybuy_ceo: 'CEO',
  easybuy_manager: 'MGR',
  easybuy_finance: 'FIN',
  easybuy_products: 'PRD',
  easybuy_loans: 'ORDER',
  easybuy_unions: 'UNI',
  easybuy_collection: 'COL',
  easybuy_support: 'SUP',
  easybuy_delivery: 'DLV',
  easybuy_warehouse: 'WHS',
  easybuy_agent: 'AGT',
  easybuy_accountant: 'ACC',
};

export function generateEasyBuyPersonalCode(
  role: EasyBuyStaffRole,
  seqNumber: number,
  existingCodes: string[] = []
): string {
  const short = EASYBUY_ROLE_SHORT_CODES[role] || 'STF';
  const paddedSeq = String(Math.max(1, Math.round(seqNumber))).padStart(3, '0');
  const existingSet = new Set(existingCodes.map((c) => String(c || '').trim().toUpperCase()));
  for (let attempt = 0; attempt < 50; attempt++) {
    const rand4 = String(Math.floor(1000 + Math.random() * 9000));
    const candidate = `EB-${short}-${paddedSeq}-${rand4}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return `EB-${short}-${paddedSeq}-${String(Date.now()).slice(-4)}`;
}

export const EASYBUY_BRANCH_OPTIONS = [
  'Jos Main',
  'Bauchi',
  'Kano',
  'Abuja',
  'Kaduna',
  'Lagos',
  'Gombe',
  'Plateau South',
] as const;

export interface EasyBuyPermissionDef {
  key: string;
  label: string;
}

export const EASYBUY_PERMISSION_CATALOG: EasyBuyPermissionDef[] = [
  { key: 'view_easybuy_wallet', label: 'View EasyBuy Wallet' },
  { key: 'approve_refund', label: 'Approve Refund' },
  { key: 'approve_loan', label: 'Approve EasyBuy (<= ₦250k)' },
  { key: 'approve_loan_high', label: 'Approve EasyBuy (> ₦250k)' },
  { key: 'add_edit_product', label: 'Add / Edit EasyBuy Products' },
  { key: 'manage_unions', label: 'Manage EasyBuy Unions' },
  { key: 'manage_collections', label: 'Overdue Recovery & Collections' },
  { key: 'manage_support', label: 'EasyBuy Support Tickets & FAQs' },
  { key: 'manage_deliveries', label: 'Dispatch & Confirm Deliveries' },
  { key: 'manage_warehouse', label: 'Warehouse Stock In / Out' },
  { key: 'register_users', label: 'Register EasyBuy Field Users' },
  { key: 'view_reports_ledger', label: 'View Ledger & Financial Reports' },
  { key: 'pay_salaries', label: 'Pay EasyBuy Staff Salaries' },
  { key: 'manage_easybuy_staff', label: 'Manage EasyBuy Staff' },
  { key: 'manage_easybuy_settings', label: 'Edit EasyBuy Settings' },
];

export const EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE: Record<EasyBuyStaffRole, string[]> = {
  easybuy_ceo: EASYBUY_PERMISSION_CATALOG.map((p) => p.key),
  easybuy_manager: [
    'view_easybuy_wallet',
    'approve_refund',
    'approve_loan',
    'manage_unions',
    'manage_collections',
    'view_reports_ledger',
  ],
  easybuy_finance: [
    'view_easybuy_wallet',
    'approve_refund',
    'pay_salaries',
    'view_reports_ledger',
  ],
  easybuy_products: ['add_edit_product'],
  easybuy_loans: ['approve_loan'],
  easybuy_unions: ['manage_unions'],
  easybuy_collection: ['manage_collections'],
  easybuy_support: ['manage_support'],
  easybuy_delivery: ['manage_deliveries'],
  easybuy_warehouse: ['manage_warehouse'],
  easybuy_agent: ['register_users'],
  easybuy_accountant: ['view_easybuy_wallet', 'view_reports_ledger'],
};

export interface EasyBuyStaffMember {
  id: string;
  staffCode: string; // UID: STAFF-EB-00X
  personalCode: string; // Unique Personal Code: EB-[ROLE]-[NUM]-[RAND4]
  name: string;
  email: string;
  phone: string;
  role: EasyBuyStaffRole;
  salary: number;
  commissionNote?: string;
  branch?: string;
  photo?: string;
  permissions?: string[];
  status: 'active' | 'suspended';
  is_demo: boolean;
  staff_type: 'demo' | 'real';
  lastLoginAt?: string | null;
  lastActiveAt: string | null;
  isOnline: boolean;
  createdAt: string;
}

export interface EasyBuyImpersonationMeta {
  isDemoImpersonation: boolean;
  impersonatedBy: string;
  openedAt: string;
}

export interface EasyBuyActivityLog {
  id: string;
  staffId: string;
  staffName: string;
  staffCode: string;
  personalCode: string;
  role: EasyBuyStaffRole;
  action: string;
  details: string;
  createdAt: string;
}

export interface EasyBuyStaffTask {
  id: string;
  title: string;
  notes: string;
  assignedToStaffId: string;
  assignedToName: string;
  assignedToRole: EasyBuyStaffRole;
  assignedByName: string;
  status: 'open' | 'in_progress' | 'completed';
  createdAt: string;
  completedAt?: string;
}

export interface EasyBuyCashCollection {
  id: string;
  orderId: string;
  orderCode: string;
  userId: string;
  userName: string;
  userUID: string;
  paymentType: 'first_deposit' | 'weekly_payment';
  amount: number;
  receiptPhoto?: string;
  notes?: string;
  collectedByStaffId: string;
  collectedByName: string;
  collectedByPersonalCode?: string;
  collectedByRole: EasyBuyStaffRole;
  status: 'pending_finance' | 'confirmed' | 'rejected';
  confirmedBy?: string;
  confirmedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface EasyBuySalaryPayment {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  role: EasyBuyStaffRole;
  monthLabel: string;
  amount: number;
  bonusAmount: number;
  totalPaid: number;
  paidBy: string;
  paidAt: string;
}

export interface EasyBuyExpense {
  id: string;
  title: string;
  category: string;
  amount: number;
  receiptPhoto?: string;
  notes?: string;
  submittedByStaffId: string;
  submittedByName: string;
  status: 'pending_manager' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface EasyBuyTicketMessage {
  id: string;
  senderName: string;
  senderType: 'user' | 'staff';
  message: string;
  createdAt: string;
}

export interface EasyBuySupportTicket {
  id: string;
  ticketCode: string;
  userName: string;
  userUID: string;
  userPhone: string;
  subject: string;
  category: 'first_deposit' | 'loan_approval' | 'receipt' | 'repayment' | 'delivery' | 'other';
  status: 'open' | 'escalated_loans' | 'escalated_finance' | 'resolved';
  messages: EasyBuyTicketMessage[];
  assignedTo?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EasyBuyFaqItem {
  id: string;
  question: string;
  answer: string;
  language: 'Hausa' | 'English';
  updatedBy: string;
  updatedAt: string;
}

export interface EasyBuyDeliveryRecord {
  id: string;
  orderId: string;
  orderCode: string;
  userName: string;
  userPhone: string;
  address: string;
  itemsSummary: string;
  totalAmount: number;
  status: 'pending_pickup' | 'picked' | 'delivered';
  riderName?: string;
  riderPhone?: string;
  proofPhoto?: string;
  deliveryBonus: number;
  updatedBy?: string;
  deliveredByCode?: string;
  deliveredByName?: string;
  createdAt: string;
  pickedAt?: string;
  deliveredAt?: string;
}

export interface EasyBuyStockMovement {
  id: string;
  productId: string | number;
  productName: string;
  type: 'stock_in' | 'stock_out' | 'audit_adjust';
  quantity: number;
  previousStock: number;
  newStock: number;
  physicalMatchesApp: boolean;
  notes?: string;
  recordedBy: string;
  createdAt: string;
}

export interface EasyBuyAgentCustomer {
  id: string;
  fullName: string;
  phone: string;
  uid: string;
  nin: string;
  address: string;
  kycStatus: 'verified' | 'pending';
  stars: number;
  activeLoanCount: number;
  completedLoanCount: number;
  commissionEarned: number;
  registeredByStaffId: string;
  registeredByName: string;
  createdAt: string;
}

export interface EasyBuyBlacklistRequest {
  id: string;
  userId: string;
  userName: string;
  userUID: string;
  userPhone: string;
  orderCode: string;
  daysOverdue: number;
  amountOwed: number;
  reason: string;
  recommendedBy: string;
  status: 'pending_manager' | 'approved' | 'rejected';
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface EasyBuyCollectionNote {
  id: string;
  orderId: string;
  orderCode: string;
  userName: string;
  userPhone: string;
  actionType: 'reminder_sent' | 'called' | 'marked_contacted';
  note: string;
  officerName: string;
  createdAt: string;
}

export interface EasyBuyDailyReport {
  id: string;
  dateLabel: string;
  submittedBy: string;
  totalLoans: number;
  totalCollected: number;
  totalOverdue: number;
  totalPending: number;
  highlights: string;
  createdAt: string;
}

export interface EasyBuyUnionAddMemberRequest {
  id: string;
  unionId: string;
  unionName: string;
  requestedByLeader: string;
  memberUid: string;
  memberName: string;
  memberStars: number;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface EasyBuyCompanyWalletSummary {
  totalFirstDepositsIn: number;
  totalWeeklyCollectedIn: number;
  totalCashConfirmedIn: number;
  totalIn: number;
  totalRefundsOut: number;
  totalSalariesOut: number;
  totalExpensesOut: number;
  totalOut: number;
  netBalance: number;
  collectedToday: number;
  profitToday: number;
}
