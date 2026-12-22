export interface ProfitWithdrawal {
  id: string | number;
  amount: number;
  bank: string;
  accountNumber: string;
  accountName?: string;
  status: 'Pending' | 'Successful' | 'Processing';
  date: string;
  timestamp: number;
  reference?: string;
}

export const SUPPORTED_BANKS = [
  'Guaranty Trust Bank (GTBank)',
  'Access Bank',
  'First Bank of Nigeria',
  'OPay (PayCom)',
  'Moniepoint MFB',
  'Zenith Bank',
  'United Bank for Africa (UBA)',
  'Kuda Bank',
  'Stanbic IBTC Bank',
  'Fidelity Bank',
  'Wema Bank / ALAT',
];

const INITIAL_PROFIT_BALANCE = 248500;

const DEFAULT_WITHDRAWALS: ProfitWithdrawal[] = [
  {
    id: 'w-101',
    amount: 50000,
    bank: 'Guaranty Trust Bank (GTBank)',
    accountNumber: '0234567890',
    accountName: 'NAZNET ENTERPRISE / JAFARU SANI',
    status: 'Successful',
    date: 'Oct 12, 2026 • 02:45 PM',
    timestamp: Date.now() - 6 * 24 * 60 * 60 * 1000,
    reference: 'NAZ-POUT-89214',
  },
  {
    id: 'w-102',
    amount: 35000,
    bank: 'OPay (PayCom)',
    accountNumber: '8160334590',
    accountName: 'JAFARU SANI BELLO',
    status: 'Successful',
    date: 'Oct 05, 2026 • 11:15 AM',
    timestamp: Date.now() - 13 * 24 * 60 * 60 * 1000,
    reference: 'NAZ-POUT-71042',
  },
];

/**
 * Gets current profit balance from localStorage ('naznet_profit_balance')
 */
export function getProfitBalance(): number {
  try {
    const raw = localStorage.getItem('naznet_profit_balance');
    if (raw === null) {
      localStorage.setItem('naznet_profit_balance', String(INITIAL_PROFIT_BALANCE));
      return INITIAL_PROFIT_BALANCE;
    }
    const val = Number(raw);
    return isNaN(val) ? INITIAL_PROFIT_BALANCE : val;
  } catch {
    return INITIAL_PROFIT_BALANCE;
  }
}

/**
 * Adds profit to `naznet_profit_balance` when transactions succeed
 */
export function addProfit(amount: number): number {
  if (amount <= 0) return getProfitBalance();
  const current = getProfitBalance();
  const updated = current + amount;
  try {
    localStorage.setItem('naznet_profit_balance', String(updated));
    // Dispatch event for UI reactivity
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_profit_updated', { detail: { balance: updated, added: amount } }));
    }
  } catch {}
  return updated;
}

/**
 * Gets list of profit withdrawals from localStorage ('naznet_withdrawals')
 */
export function getProfitWithdrawals(): ProfitWithdrawal[] {
  try {
    const raw = localStorage.getItem('naznet_withdrawals');
    if (!raw) {
      localStorage.setItem('naznet_withdrawals', JSON.stringify(DEFAULT_WITHDRAWALS));
      return DEFAULT_WITHDRAWALS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_WITHDRAWALS;
  } catch {
    return DEFAULT_WITHDRAWALS;
  }
}

/**
 * Submits a new withdrawal request:
 * - Checks if amount <= profit_balance and min 5000
 * - Deducts from profit_balance
 * - Creates and saves record to `naznet_withdrawals`
 */
export function submitProfitWithdrawal(data: {
  amount: number;
  bank: string;
  accountNumber: string;
  accountName?: string;
}): { success: boolean; error?: string; withdrawal?: ProfitWithdrawal; newBalance: number } {
  const currentBalance = getProfitBalance();

  if (!data.amount || data.amount < 5000) {
    return {
      success: false,
      error: 'Minimum withdrawal amount is ₦5,000.',
      newBalance: currentBalance,
    };
  }

  if (data.amount > currentBalance) {
    return {
      success: false,
      error: `Insufficient profit balance. Available: ₦${currentBalance.toLocaleString()}.`,
      newBalance: currentBalance,
    };
  }

  if (!data.accountNumber || data.accountNumber.trim().length < 10) {
    return {
      success: false,
      error: 'Please enter a valid 10-digit account number.',
      newBalance: currentBalance,
    };
  }

  if (!data.bank || !data.bank.trim()) {
    return {
      success: false,
      error: 'Please select a destination bank.',
      newBalance: currentBalance,
    };
  }

  const newBalance = currentBalance - data.amount;
  const now = new Date();
  const formattedDate = now.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }) + ' • ' + now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  const record: ProfitWithdrawal = {
    id: `w-${Date.now()}`,
    amount: data.amount,
    bank: data.bank,
    accountNumber: data.accountNumber.trim(),
    accountName: data.accountName || 'NAZNET COMMERCIAL / JAFARU SANI',
    status: 'Pending',
    date: formattedDate,
    timestamp: Date.now(),
    reference: `NAZ-POUT-${Math.floor(10000 + Math.random() * 90000)}`,
  };

  try {
    localStorage.setItem('naznet_profit_balance', String(newBalance));
    const withdrawals = getProfitWithdrawals();
    const updated = [record, ...withdrawals];
    localStorage.setItem('naznet_withdrawals', JSON.stringify(updated));

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_profit_updated', { detail: { balance: newBalance, withdrawal: record } }));
    }
  } catch (e) {
    console.error('Error saving withdrawal:', e);
  }

  return {
    success: true,
    withdrawal: record,
    newBalance,
  };
}

/**
 * Calculates estimated profit made this week
 */
export function getThisWeekProfit(): number {
  const balance = getProfitBalance();
  // 35% of current accumulated profits or recent window
  return Math.round(balance * 0.34);
}
