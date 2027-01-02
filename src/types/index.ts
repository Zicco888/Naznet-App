export type ScreenId =
  | 'splash'
  | 'auth'
  | 'set_pin'
  | 'reset_pin'
  | 'home'
  | 'buy_data'
  | 'airtime'
  | 'electricity'
  | 'water_bill'
  | 'exam_pin'
  | 'fund_wallet'
  | 'transfer'
  | 'swap_wallet'
  | 'transactions'
  | 'referral'
  | 'profile'
  | 'support'
  | 'success'
  | 'admin'
  | 'admin_migration'
  | 'app_lock'
  | 'staff_login'
  | 'staff_dashboard'
  | 'easybuy'
  | 'easybuy_staff_login'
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
  | 'easybuy_accountant'
  | 'market'
  | 'merchant_register'
  | 'merchant_dashboard'
  | 'explore_nigeria'
  | 'single_shop'
  | 'company_profile'
  | 'factory_profile'
  | 'farm_profile'
  | 'escrow_info'
  | 'shop_riders'
  | 'frozen';

export type NetworkType = 'MTN' | 'Airtel' | 'Glo' | '9mobile';

export interface DataPlan {
  id: string | number;
  network: NetworkType | string;
  type?: 'SME' | 'Gifting' | 'Corporate' | string;
  planType?: 'SME' | 'Gifting' | 'Corporate' | string;
  size: string;
  price: number;
  providerCost?: number;
  validity?: string;
  providerPlanId?: string;
  providerNetworkId?: number;
  providerSynced?: boolean;
}

export type TransactionDirection = 'CREDIT' | 'DEBIT';

export type TransactionType =
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'WALLET_SWAP'
  | 'EASYBUY_PAYMENT'
  | 'DATA'
  | 'AIRTIME'
  | 'ELECTRICITY'
  | 'CABLE'
  | 'WATER'
  | 'EXAM'
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'BANK_TRANSFER'
  | 'SHOP_ORDER'
  | 'INVOICE'
  | 'REFERRAL_BONUS'
  | 'REFUND'
  | 'ADJUSTMENT'
  | 'data'
  | 'airtime'
  | 'electricity'
  | 'water'
  | 'exam'
  | 'deposit'
  | 'referral_bonus'
  | 'bank_transfer'
  | 'transfer'
  | 'transfer_in'
  | 'transfer_out'
  | 'wallet_swap_in'
  | 'wallet_swap_out'
  | 'withdrawal';

export interface Transaction {
  id: string | number;
  userId?: string;
  userName?: string;
  category?:
    | 'data'
    | 'airtime'
    | 'electricity'
    | 'water'
    | 'exam'
    | 'deposit'
    | 'referral_bonus'
    | 'bank_transfer'
    | 'transfer'
    | 'swap'
    | 'easybuy'
    | 'withdrawal'
    | 'market'
    | 'invoices'
    | string;
  type: TransactionType | string;
  direction?: TransactionDirection;
  wallet?: 'vtu' | 'easybuy' | 'bonus' | 'commission' | string;
  balance_before?: number | null;
  balance_after?: number | null;
  idempotency_key?: string;
  label?: string;
  title: string;
  service?: string;
  details?: string;
  description?: string;
  amount: number;
  status: 'Successful' | 'Pending' | 'Failed' | string;
  reference?: string;
  referenceId?: string;
  date: string;
  timestamp?: string | number;
  createdAt?: string;
  phone?: string;
  userPhoneFromKey?: string;
  token?: string;
  network?: NetworkType | string;
  planSize?: string;
  dataType?: 'SME' | 'Gifting' | 'Corporate' | string;
  providerCost?: number;
  costPrice?: number;
  sellingPrice?: number;
  profit?: number;
  profitAmount?: number;
  previousBalance?: number;
  newBalance?: number;
  recipient?: string;
  sender?: string;
  bank?: string;
  invoiceId?: string;
  invoiceNumber?: string;
  invoiceRole?: 'buyer' | 'seller';
  orderId?: string;
  orderNumber?: string;
  orderRole?: 'buyer' | 'seller';
  shopId?: string | null;
  shopName?: string;
  buyerName?: string;
  itemsSummary?: string;
  shopLogoUrl?: string | null;
  isCredit?: boolean;
  method?: 'Paystack' | string;
  grossAmount?: number;
  feeAmount?: number;
  gatewayFee?: number;
  netAmount?: number;
  paystackRef?: string;
  receiptType?: 'vtu' | 'market' | string;
  provider?: string;
  providerUsed?: 'inlomax' | 'maskawa' | string;
  fallbackAttempted?: boolean;
  primaryFailureReason?: string;
  metadata?: Record<string, any>;
}

export interface UserSaleCredit {
  totalApprovedCredit: number;
  goodsTakenTotal: number;
  totalPaid: number;
  easyBuyBalance: number;
  remainingGoodsPayment: number;
  goodsCreditAvailable: number;
  pendingReservedTotal?: number;
  stars: number;
  starLevel?: string;
  balanceVersion?: number;
  eligible: boolean;
  activeOrdersCount: number;
  pendingAppsCount: number;
  totalPaidWeeks: number;
  totalWeeks: number;
  orders: any[];
}

export interface StarProgressData {
  stars: 1 | 2 | 3 | 4 | 5;
  level: string;
  totalTransactions: number;
  currentTier: { star: 1 | 2 | 3 | 4 | 5; name: string; minTx: number };
  nextTier: { star: 1 | 2 | 3 | 4 | 5; name: string; minTx: number } | null;
  remainingToNext: number;
  progressPercent: number;
  isMaxLevel: boolean;
  settingsVersion: number;
  settingsUpdatedAt: string;
  settingsUpdatedBy: string;
}

export interface User {
  id: string;
  fullName: string;
  phoneNumber: string;
  email: string;
  walletBalance: number;
  easyBuyBalance?: number;
  stars?: number;
  starLevel?: string;
  starProgress?: StarProgressData;
  qualifyingTxCount?: number;
  balanceVersion?: number;
  walletId: string;
  virtualAccountWema: {
    accountNumber: string;
    accountName: string;
    bankName: string;
  };
  paystack_account_number?: string;
  paystack_bank_name?: string;
  paystack_account_name?: string;
  paystackDVA?: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    bankId?: number | string | null;
  } | null;
  referralCode: string;
  referredBy?: string;
  referralBalance: number;
  totalReferralEarnings: number;
  isVerified: boolean;
  avatarUrl?: string;
  hasMadeFirstPurchase: boolean;
  transactionPin?: string;
  pin?: string;
  hasPin?: boolean;
  isMerchant?: boolean;
  hasBusiness?: boolean;
  role?: string;
  merchantId?: string;
  shopName?: string;
  businessCategory?: 'Market Shop' | 'Company' | 'Factory' | 'Farm';
  cacRcNumber?: string;
  isFrozen?: boolean;
  frozenReason?: string;
  frozenAt?: string;
  frozenBy?: string;
  accountStatus?: string;
  saleCredit?: UserSaleCredit;
}

export interface ReferralCommission {
  id: string;
  userId?: string;
  name?: string;
  phone?: string;
  referrerId?: string;
  referrerCode?: string;
  referredUserId?: string;
  referredUser: string;
  referredUserName?: string;
  referredUserPhone?: string;
  isQualified: boolean;
  commissionAmount: number;
  earning: number;
  status: 'pending' | 'qualified' | 'paid' | 'earned';
  date: string;
  createdAt: string;
  qualifiedAt?: string;
}

export interface UnifiedReferral {
  id: string;
  referrer_code: string;
  referrer_id: string;
  referrer_name?: string;
  referred_user_id: string;
  referred_name: string;
  referred_phone: string;
  status: 'pending' | 'qualified' | 'paid';
  amount: number;
  date: string;
  created_at: string;
  qualified_at?: string;
}

export interface ReferralWithdrawal {
  id: string;
  userId: string;
  amount: number;
  status: 'completed' | 'pending';
  createdAt: string;
}

export interface AdminStats {
  totalUsers: number;
  totalDeposits: number;
  totalSales: number;
  totalProfit: number;
  referralLiability: number;
  totalReferralPaid: number;
  pendingCommissions: number;
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  isDefault: boolean;
}

export interface SecuritySettings {
  pinSet: boolean;
  biometricsEnabled: boolean;
  transactionPin?: string;
}

export interface NotificationSettings {
  pushNotifications: boolean;
  emailAlerts: boolean;
  smsAlerts: boolean;
  transactionAlerts: boolean;
  marketingOffers: boolean;
}

