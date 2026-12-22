import { Transaction } from '../types';

/**
 * Returns the currently active logged in user from localStorage ('naznet_current_user')
 */
export const getCurrentUserFromStorage = (): { id?: string; phone?: string; name?: string; email?: string } => {
  try {
    return JSON.parse(localStorage.getItem('naznet_current_user') || '{}');
  } catch {
    return {};
  }
};

/**
 * Loads transactions for the current user from localStorage (`naznet_transactions_${userId}`)
 */
export const getTransactionsForCurrentUser = (overrideUserId?: string): Transaction[] => {
  try {
    const currentUser = JSON.parse(localStorage.getItem('naznet_current_user') || '{}');
    const userId = overrideUserId || currentUser.id || currentUser.phone || 'guest';
    const key = `naznet_transactions_${userId}`;
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

/**
 * Saves a transaction to BOTH personal user storage and the global admin backup key ('naznet_all_transactions')
 * as required by the Admin visibility specification.
 */
export const saveTransaction = (tx: Transaction, explicitPhone?: string) => {
  const currentUser = getCurrentUserFromStorage();
  const currentUserPhone =
    explicitPhone ||
    tx.userPhoneFromKey ||
    tx.phone ||
    currentUser.phone ||
    currentUser.id ||
    'guest';

  // 1. Save to personal key
  const personalKey = `naznet_transactions_${currentUserPhone}`;
  try {
    const personal: Transaction[] = JSON.parse(localStorage.getItem(personalKey) || '[]');
    // Add to front, deduplicate by id / reference
    const filteredPersonal = personal.filter(
      (item) => (item.id !== tx.id && (!tx.reference || item.reference !== tx.reference))
    );
    const updatedPersonal = [tx, ...filteredPersonal];
    localStorage.setItem(personalKey, JSON.stringify(updatedPersonal));
  } catch (e) {
    console.error('Error saving personal transaction:', e);
  }

  // 2. ALSO save to global admin key
  const globalKey = 'naznet_all_transactions';
  try {
    const globalAll: Transaction[] = JSON.parse(localStorage.getItem(globalKey) || '[]');
    const filteredGlobal = globalAll.filter(
      (item) => (item.id !== tx.id && (!tx.reference || item.reference !== tx.reference))
    );
    const updatedGlobal = [tx, ...filteredGlobal];
    localStorage.setItem(globalKey, JSON.stringify(updatedGlobal));
  } catch (e) {
    console.error('Error saving global admin transaction:', e);
  }
};

/**
 * Legacy wrapper: Saves a new transaction to personal storage AND global admin backup key
 */
export const saveTransactionForCurrentUser = (
  newTx: Partial<Transaction>,
  overrideUserId?: string
): { tx: Transaction; all: Transaction[] } => {
  const currentUser = getCurrentUserFromStorage();
  const userId = overrideUserId || currentUser.id || currentUser.phone || 'guest';

  const txWithUser: Transaction = {
    id: newTx.id || Date.now(),
    userId: userId,
    category: newTx.category,
    type: newTx.type || 'data',
    title: newTx.title || 'Transaction',
    service: newTx.service || 'NAZNET Service',
    details: newTx.details || '',
    amount: newTx.amount || 0,
    status: (newTx.status as any) || 'Successful',
    reference: newTx.reference || `NAZN${Date.now()}`,
    referenceId: newTx.referenceId || newTx.reference || `NAZN${Date.now()}`,
    date: newTx.date || new Date().toLocaleString(),
    timestamp: newTx.timestamp || Date.now(),
    phone: newTx.phone,
    userPhoneFromKey: userId,
    token: newTx.token,
    network: newTx.network,
  };

  saveTransaction(txWithUser, userId);

  const personalKey = `naznet_transactions_${userId}`;
  const all: Transaction[] = JSON.parse(localStorage.getItem(personalKey) || '[]');
  return { tx: txWithUser, all };
};

/**
 * Aggregates ALL transactions across ALL users for Admin Overview pages
 * Loops all localStorage keys starting with 'naznet_transactions_'
 * and merges with 'naznet_all_transactions'. Deduplicates by referenceId or id,
 * sorts newest first.
 */
export function getAllTransactionsForAdmin(): Transaction[] {
  let allTransactions: Transaction[] = [];

  // Loop all localStorage keys
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('naznet_transactions_')) {
      try {
        const userTx: Transaction[] = JSON.parse(localStorage.getItem(key) || '[]');
        // Add user phone from key for admin visibility
        const userPhone = key.replace('naznet_transactions_', '');
        userTx.forEach((tx) => {
          tx.userPhoneFromKey = tx.userPhoneFromKey || userPhone; // keep original owner
          if (!tx.phone) {
            tx.phone = userPhone;
          }
          if (!tx.referenceId && tx.reference) {
            tx.referenceId = tx.reference;
          }
          allTransactions.push(tx);
        });
      } catch (e) {}
    }
  }

  // Also check global backup key
  try {
    const globalTx: Transaction[] = JSON.parse(localStorage.getItem('naznet_all_transactions') || '[]');
    allTransactions = allTransactions.concat(globalTx);
  } catch (e) {}

  // Do not auto-inject mock data - only real user transactions are used

  // Sort by date newest first
  allTransactions.sort((a, b) => {
    const timeB = new Date(b.timestamp || b.date).getTime() || 0;
    const timeA = new Date(a.timestamp || a.date).getTime() || 0;
    return timeB - timeA;
  });

  // Remove duplicates by referenceId or reference or id
  const unique: Transaction[] = [];
  const seen = new Set<string>();
  for (const tx of allTransactions) {
    const key = String(tx.referenceId || tx.reference || tx.id);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(tx);
    }
  }

  return unique;
}

/**
 * Sets current user in localStorage ('naznet_current_user')
 * Formats: { id: phone, phone: phone, name: name }
 */
export const setCurrentUserInStorage = (userData: {
  id?: string;
  phone?: string;
  name?: string;
  fullName?: string;
  email?: string;
}) => {
  try {
    const phone = (userData.phone || userData.id || '').trim();
    const name = (userData.name || userData.fullName || '').trim();
    const id = phone || (userData.id || 'guest').trim();
    localStorage.setItem(
      'naznet_current_user',
      JSON.stringify({
        id: phone || id,
        phone: phone || id,
        name: name,
      })
    );
  } catch {}
};
