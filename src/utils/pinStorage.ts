import { normalizePhone } from './staffStorage';

/**
 * Gets the stored 4-digit transaction PIN for a user
 * Checks `naznet_pin_${userPhone}` and fallback `naznet_tx_pin`
 */
export function getUserPin(phone?: string): string | null {
  try {
    if (phone) {
      const cleanPhone = normalizePhone(phone);
      const specificPin = localStorage.getItem(`naznet_pin_${cleanPhone}`);
      if (specificPin && specificPin.length === 4) return specificPin;

      // Also check unnormalized raw key
      const rawPin = localStorage.getItem(`naznet_pin_${phone}`);
      if (rawPin && rawPin.length === 4) return rawPin;
    }

    // Check currently logged in user phone from naznet_current_user
    const currentUserRaw = localStorage.getItem('naznet_current_user');
    if (currentUserRaw) {
      const parsed = JSON.parse(currentUserRaw);
      const currPhone = parsed.phone || parsed.id;
      if (currPhone) {
        const cleanCurr = normalizePhone(currPhone);
        const pin = localStorage.getItem(`naznet_pin_${cleanCurr}`);
        if (pin && pin.length === 4) return pin;
      }
    }

    // Check user object in localStorage
    const userRaw = localStorage.getItem('naznet_user');
    if (userRaw) {
      const userObj = JSON.parse(userRaw);
      if (userObj.transactionPin && String(userObj.transactionPin).length === 4) {
        return String(userObj.transactionPin);
      }
      if (userObj.phoneNumber) {
        const pin = localStorage.getItem(`naznet_pin_${normalizePhone(userObj.phoneNumber)}`);
        if (pin && pin.length === 4) return pin;
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Checks if a user has configured a 4-digit transaction PIN
 */
export function hasUserPin(phone?: string): boolean {
  return getUserPin(phone) !== null;
}

/**
 * Sets and saves the 4-digit transaction PIN for a user
 * - Saves to localStorage `naznet_pin_${userPhone}`
 * - Also updates `naznet_tx_pin` and user object `user.transactionPin`
 */
export function setUserPin(phone: string, pin: string): boolean {
  if (!pin || pin.length !== 4) return false;

  try {
    const cleanPhone = normalizePhone(phone);
    if (cleanPhone) {
      localStorage.setItem(`naznet_pin_${cleanPhone}`, pin);
      localStorage.setItem(`naznet_pin_${phone}`, pin);
    }
    localStorage.setItem('naznet_tx_pin', pin);

    // Update user object in naznet_user
    const userRaw = localStorage.getItem('naznet_user');
    if (userRaw) {
      const userObj = JSON.parse(userRaw);
      userObj.transactionPin = pin;
      userObj.hasPin = true;
      localStorage.setItem('naznet_user', JSON.stringify(userObj));
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_pin_updated', { detail: { phone: cleanPhone, pin } }));
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Verifies whether an entered 4-digit PIN matches the user's stored PIN
 */
export function verifyUserPin(phone: string | undefined, enteredPin: string): boolean {
  const stored = getUserPin(phone);
  if (!stored) return false;
  return stored === enteredPin.trim();
}
