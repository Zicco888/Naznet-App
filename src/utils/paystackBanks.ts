import { Transaction } from '../types';
import { getUsersV3, saveUsersV3, getCurrentNaznetUser, setCurrentUserV3 } from './userStorage';
import { saveTransaction } from './transactionStorage';
import { getUserKyc } from './kycStorage';

export interface NigerianBank {
  name: string;
  code: string;
  shortName: string;
  color: string;
  textColor?: string;
  popular?: boolean;
}

export const NIGERIAN_BANKS: NigerianBank[] = [
  { name: 'OPay Digital Services', code: '999992', shortName: 'OPay', color: '#13B887', popular: true },
  { name: 'Kuda Microfinance Bank', code: '50211', shortName: 'Kuda', color: '#40196D', popular: true },
  { name: 'Moniepoint Microfinance Bank', code: '50515', shortName: 'Moniepoint', color: '#0366D6', popular: true },
  { name: 'Access Bank', code: '044', shortName: 'Access', color: '#002B49', popular: true },
  { name: 'Guaranty Trust Bank (GTBank)', code: '058', shortName: 'GTBank', color: '#E44E19', popular: true },
  { name: 'First Bank of Nigeria', code: '011', shortName: 'FirstBank', color: '#112244', popular: true },
  { name: 'United Bank for Africa (UBA)', code: '033', shortName: 'UBA', color: '#D81E05', popular: true },
  { name: 'Zenith Bank', code: '057', shortName: 'Zenith', color: '#CE1126', popular: true },
  { name: 'Wema Bank (ALAT)', code: '035', shortName: 'Wema', color: '#7E1D74', popular: true },
  { name: 'Stanbic IBTC Bank', code: '221', shortName: 'Stanbic', color: '#0A2540' },
  { name: 'Sterling Bank', code: '232', shortName: 'Sterling', color: '#AF1518' },
  { name: 'Fidelity Bank', code: '070', shortName: 'Fidelity', color: '#002B49' },
  { name: 'First City Monument Bank (FCMB)', code: '214', shortName: 'FCMB', color: '#5C2D91' },
  { name: 'Union Bank of Nigeria', code: '032', shortName: 'Union Bank', color: '#0097D9' },
  { name: 'Polaris Bank', code: '076', shortName: 'Polaris', color: '#56257E' },
  { name: 'Jaiz Bank', code: '301', shortName: 'Jaiz', color: '#0E5C38' },
  { name: 'TAJ Bank', code: '302', shortName: 'TAJ', color: '#9B1B30' },
  { name: 'Lotus Bank', code: '303', shortName: 'Lotus', color: '#1A4D2E' },
  { name: 'Ecobank Nigeria', code: '050', shortName: 'Ecobank', color: '#005D87' },
  { name: 'Keystone Bank', code: '082', shortName: 'Keystone', color: '#005596' },
  { name: 'Unity Bank', code: '215', shortName: 'Unity', color: '#F37023' },
  { name: 'Providus Bank', code: '101', shortName: 'Providus', color: '#EC6608' },
  { name: 'Standard Chartered Bank', code: '068', shortName: 'StanChart', color: '#007A3D' },
  { name: 'VFD Microfinance Bank', code: '566', shortName: 'VFD', color: '#C8102E' },
  { name: 'FairMoney MFB', code: '51318', shortName: 'FairMoney', color: '#2B50F6' },
  { name: 'Carbon (One Finance)', code: '565', shortName: 'Carbon', color: '#1B1464' },
  { name: 'Dot Microfinance Bank', code: '50230', shortName: 'Dot', color: '#FF4500' },
  { name: 'Raven Bank', code: '51321', shortName: 'Raven', color: '#105DFB' },
  { name: 'Rubies Bank', code: '125', shortName: 'Rubies', color: '#D91448' },
  { name: 'Eyowo MFB', code: '50126', shortName: 'Eyowo', color: '#3A3A3A' },
];

/**
 * Fee policy:
 * - Free for Naznet P2P
 * - Other banks: N20 if below N5,000, N50 if N5,000 and above
 */
export const calculateBankTransferFee = (amount: number): number => {
  if (amount <= 0) return 0;
  return amount < 5000 ? 20 : 50;
};

/**
 * Name Enquiry Resolver:
 * Resolves 10-digit NUBAN account number with realistic names
 */
const DETERMINISTIC_NAMES: string[] = [
  'SAIFULLAHI MUHAMMAD',
  'AISHA BELLO',
  'IBRAHIM YUSUF DANGANA',
  'FATIMA ABUBAKAR',
  'USMAN DANLAMI',
  'ZAINAB ALIYU HASSAN',
  'EMMANUEL CHUKWUEMEKA',
  'OLUWASEUN ADEBAYO',
  'MARYAM SULEIMAN',
  'CHIDERA BLESSING OKAFOR',
  'BASHIR AHMAD GARBA',
  'HABEEB ABDULLAHI',
  'NURA HARUNA JOS',
  'RABIATU MOHAMMED',
];

export const resolveBankAccountName = async (
  accountNumber: string,
  bankCode: string
): Promise<{ success: boolean; accountName?: string; error?: string }> => {
  const cleanAccount = accountNumber.replace(/\D/g, '').slice(0, 10);
  if (cleanAccount.length !== 10) {
    return { success: false, error: 'Account number must be 10 digits' };
  }

  // Simulate network latency for Paystack Resolve Account API
  await new Promise((resolve) => setTimeout(resolve, 450));

  if (cleanAccount.startsWith('78') || cleanAccount.endsWith('346') || cleanAccount.includes('7878')) {
    return { success: true, accountName: 'SAIFULLAHI MUHAMMAD' };
  }

  let sum = 0;
  for (let i = 0; i < cleanAccount.length; i++) {
    sum = (sum * 7 + cleanAccount.charCodeAt(i) + bankCode.charCodeAt(i % bankCode.length)) % 100000;
  }
  const nameIndex = sum % DETERMINISTIC_NAMES.length;
  const resolvedName = DETERMINISTIC_NAMES[nameIndex];

  return {
    success: true,
    accountName: resolvedName,
  };
};

export interface BankTransferParams {
  senderAccountOrPhone: string;
  recipientBank: NigerianBank;
  recipientAccountNumber: string;
  recipientAccountName: string;
  amount: number;
  narration?: string;
}

export interface BankTransferResult {
  success: boolean;
  message?: string;
  reference?: string;
  sessionReference?: string;
  fee?: number;
  totalDebited?: number;
  newBalance?: number;
  transaction?: Transaction;
}

/**
 * Execute interbank transfer via Paystack Transfer rail
 */
export const executePaystackBankTransfer = (
  params: BankTransferParams
): BankTransferResult => {
  const {
    senderAccountOrPhone,
    recipientBank,
    recipientAccountNumber,
    recipientAccountName,
    amount,
    narration,
  } = params;

  if (amount < 100) {
    return { success: false, message: 'Minimum transfer amount is ₦100.' };
  }

  const fee = calculateBankTransferFee(amount);
  const totalDebited = amount + fee;

  const users = getUsersV3();
  const current = getCurrentNaznetUser();
  const target = senderAccountOrPhone || current.accountNumber || current.phone;

  const senderIndex = users.findIndex(
    (u) =>
      u.accountNumber === target ||
      u.phone === target ||
      (target && u.phone && u.phone.endsWith(target.slice(-10)))
  );

  if (senderIndex === -1) {
    return { success: false, message: 'Sender account not found.' };
  }

  const sender = users[senderIndex];

  // 1. Check wallet balance for amount + fee
  if (sender.balance < totalDebited) {
    return {
      success: false,
      message: `Insufficient funds. Transfer requires ₦${amount.toLocaleString()} + ₦${fee} fee (Total: ₦${totalDebited.toLocaleString()}), but your balance is ₦${sender.balance.toLocaleString()}.00.`,
    };
  }

  // 2. CBN KYC Tier Limit Check
  const userKyc = getUserKyc(sender.phone || sender.accountNumber);
  const tierLimit = userKyc.limits.perTransaction;
  if (amount > tierLimit) {
    const currentLimitFormatted = `₦${tierLimit.toLocaleString()}`;
    const nextTierTarget = userKyc.tier === 1 ? 'Tier 2 to withdraw ₦500k' : 'Tier 3 to withdraw ₦5M+';
    return {
      success: false,
      message: `Your limit is ${currentLimitFormatted}. Upgrade to ${nextTierTarget}. Go to Profile > Verification (KYC).`,
    };
  }

  // 3. Deduct from sender balance
  sender.balance -= totalDebited;
  saveUsersV3(users);

  // Sync to current user in localStorage
  if (sender.accountNumber === current.accountNumber || sender.phone === current.phone) {
    setCurrentUserV3(sender);
    try {
      const existingUserRaw = localStorage.getItem('naznet_user');
      if (existingUserRaw) {
        const u = JSON.parse(existingUserRaw);
        u.walletBalance = sender.balance;
        localStorage.setItem('naznet_user', JSON.stringify(u));
      }
    } catch {}
  }

  const timestamp = Date.now();
  const paystackRef = `PSK_TRF_${timestamp}_${Math.floor(1000 + Math.random() * 9000)}`;
  const dateStr = new Date().toISOString();

  // 4. Create Transaction Record with type: 'bank_transfer'
  const tx: Transaction = {
    id: `tx_${timestamp}_bank`,
    userId: sender.accountNumber,
    userPhoneFromKey: sender.phone,
    phone: sender.phone,
    type: 'bank_transfer',
    category: 'bank_transfer',
    title: `Transfer to ${recipientAccountName} (${recipientBank.shortName})`,
    service: `Bank Transfer (${recipientBank.shortName})`,
    details: `Interbank transfer to ${recipientAccountName} - ${recipientBank.name} (${recipientAccountNumber}). Fee: ₦${fee}. Narration: ${narration || 'Funds Transfer'}`,
    amount: -totalDebited,
    status: 'Successful',
    date: dateStr,
    timestamp: timestamp,
    reference: paystackRef,
    referenceId: paystackRef,
    recipient: `${recipientAccountName} - ${recipientBank.shortName}`,
    bank: recipientBank.name,
    previousBalance: sender.balance + totalDebited,
    newBalance: sender.balance,
  };

  saveTransaction(tx, sender.accountNumber);
  if (sender.phone && sender.phone !== sender.accountNumber) {
    saveTransaction(tx, sender.phone);
  }

  try {
    const rawState = localStorage.getItem('naznet_app_state');
    if (rawState) {
      const parsed = JSON.parse(rawState);
      if (Array.isArray(parsed.transactions)) {
        parsed.transactions.unshift(tx);
        localStorage.setItem('naznet_app_state', JSON.stringify(parsed));
      }
    }
  } catch {}

  window.dispatchEvent(new CustomEvent('naznet_users_updated', { detail: sender }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_users_v3' }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'naznet_all_transactions' }));

  return {
    success: true,
    reference: paystackRef,
    sessionReference: `PSK_SES_${timestamp}`,
    fee,
    totalDebited,
    newBalance: sender.balance,
    transaction: tx,
  };
};
