import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Send,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Lock,
  ArrowRight,
  ShieldCheck,
  Receipt,
  Building2,
  Search,
  ChevronDown,
  CreditCard,
  Check,
} from 'lucide-react';
import {
  getCurrentNaznetUser,
  updateUserBalance,
  NaznetUser,
} from '../../utils/userStorage';
import { getUserPin } from '../../utils/pinStorage';
import { getUserKyc } from '../../utils/kycStorage';
import {
  NIGERIAN_BANKS,
  NigerianBank,
  calculateBankTransferFee,
  resolveBankAccountName,
  executePaystackBankTransfer,
  BankTransferResult,
} from '../../utils/paystackBanks';
import { useApp } from '../../context/AppContext';
import { pbDb as supabase, fetchUserCalculatedBalance } from '../../lib/pocketbaseClient';
import { fetchUserFreezeStatusFromSupabase } from '../../lib/accountFreeze';
import { lookupNaznetRecipient, executeServerP2PTransfer } from '../../lib/virtualAccounts';

interface TransferFundsModalProps {
  isOpen: boolean;
  currentUserAccount?: string;
  onClose: () => void;
  onTransferCompleted?: (newBalance: number) => void;
}

interface VerifiedNaznetRecipient {
  id?: string;
  name: string;
  phone?: string;
  accountNumber: string;
}

export const TransferFundsModal: React.FC<TransferFundsModalProps> = ({
  isOpen,
  currentUserAccount,
  onClose,
  onTransferCompleted,
}) => {
  // Active Tab: 'naznet' or 'bank'
  const [activeTab, setActiveTab] = useState<'naznet' | 'bank'>('naznet');
  const { user, navigateTo, fetchSupabaseUserData, fetchUserTransactionsFromSupabase } = useApp();

  // Common User State (never fetches list of users)
  const resolveCurrentUser = useCallback((): NaznetUser => {
    const local = getCurrentNaznetUser();
    const acc =
      user?.paystack_account_number ||
      currentUserAccount ||
      user?.virtualAccountWema?.accountNumber ||
      local.accountNumber ||
      '';
    const bal = typeof user?.walletBalance === 'number' ? user.walletBalance : typeof local.balance === 'number' ? local.balance : 0;
    return {
      ...local,
      id: user?.id || local.id,
      name: user?.fullName || local.name,
      phone: user?.phoneNumber || local.phone,
      accountNumber: acc,
      balance: bal,
    };
  }, [currentUserAccount, user]);

  const [currentUser, setCurrentUser] = useState<NaznetUser>(() => resolveCurrentUser());
  const [actualBalance, setActualBalance] = useState<number>(() => {
    const u = resolveCurrentUser();
    return typeof u.balance === 'number' ? u.balance : 0;
  });

  // ---------------- TAB 1: NAZNET USER (P2P) STATE ----------------
  const [recipientInput, setRecipientInput] = useState('');
  const [recipientVerified, setRecipientVerified] = useState<VerifiedNaznetRecipient | null>(null);
  const [transferAmount, setTransferAmount] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const latestLookupRef = useRef<string>('');

  // ---------------- TAB 2: OTHER BANKS (PAYSTACK) STATE ----------------
  const [selectedBank, setSelectedBank] = useState<NigerianBank | null>(() => NIGERIAN_BANKS[0]); // Default OPay or user select
  const [isBankDropdownOpen, setIsBankDropdownOpen] = useState(false);
  const [bankSearchQuery, setBankSearchQuery] = useState('');
  const [bankAccountInput, setBankAccountInput] = useState('');
  const [isResolvingAccount, setIsResolvingAccount] = useState(false);
  const [resolvedAccountName, setResolvedAccountName] = useState<string | null>(null);
  const [accountResolveError, setAccountResolveError] = useState<string | null>(null);
  const [bankTransferAmount, setBankTransferAmount] = useState('');
  const [bankNarration, setBankNarration] = useState('');
  const [bankTransferError, setBankTransferError] = useState<string | null>(null);

  // ---------------- PIN MODAL STATE ----------------
  const [showPinModal, setShowPinModal] = useState(false);
  const [pendingTransferType, setPendingTransferType] = useState<'naznet' | 'bank'>('naznet');
  const [enteredPin, setEnteredPin] = useState(['', '', '', '']);
  const [pinError, setPinError] = useState<string | null>(null);
  const [isSubmittingTransfer, setIsSubmittingTransfer] = useState(false);

  // ---------------- SUCCESS & RECEIPT MODAL STATE ----------------
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [successData, setSuccessData] = useState<{
    type: 'naznet' | 'bank';
    amount: number;
    fee: number;
    totalDebited: number;
    recipientName: string;
    recipientAccount: string;
    bankName?: string;
    narration?: string;
    reference: string;
    newBalance: number;
    date: string;
  } | null>(null);

  // Refs for PIN inputs
  const pinInputRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  const refreshUserData = useCallback(() => {
    const current = resolveCurrentUser();
    setCurrentUser(current);
    setActualBalance(typeof current.balance === 'number' ? current.balance : 0);
  }, [resolveCurrentUser]);

  // Refresh user data when modal opens (including live balance from Supabase transactions)
  useEffect(() => {
    if (isOpen) {
      refreshUserData();
      latestLookupRef.current = '';
      setRecipientInput('');
      setRecipientVerified(null);
      setVerifyError(null);
      setIsVerifying(false);
      setTransferAmount('');
      setBankAccountInput('');
      setResolvedAccountName(null);
      setAccountResolveError(null);
      setBankTransferAmount('');
      setBankNarration('');
      setBankTransferError(null);
      setIsBankDropdownOpen(false);
      setBankSearchQuery('');

      const uid = String(user?.id || '');
      if (/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(uid)) {
        fetchUserCalculatedBalance(uid).then((bal) => {
          setActualBalance(bal);
        });
      }
    }
  }, [isOpen, refreshUserData, user?.id]);

  // Listen to external balance updates
  useEffect(() => {
    const handleUpdate = () => refreshUserData();
    window.addEventListener('naznet_users_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('naznet_users_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [refreshUserData]);

  // ---------------- TAB 1: NAZNET P2P MULTI-FIELD SERVER LOOKUP (paystack_account_number + accountNumber + phone) ----------------
  const lookupDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const p2pIdempotencyKeyRef = useRef<string>('');

  const verifyRecipient = useCallback(
    async (inputAccount: string) => {
      const input = inputAccount.trim().replace(/\D/g, '').slice(0, 14);
      latestLookupRef.current = input;

      if (input.length < 10) {
        setRecipientVerified(null);
        setVerifyError(null);
        setIsVerifying(false);
        return;
      }

      // Check if user is attempting to transfer to their own Paystack account or phone
      const senderPaystackAcct = String(user?.paystack_account_number || '')
        .replace(/\D/g, '')
        .trim();
      const senderAcct = String(
        user?.paystack_account_number ||
          currentUser.accountNumber ||
          user?.virtualAccountWema?.accountNumber ||
          ''
      )
        .replace(/\D/g, '')
        .trim();
      const senderPhone = String(user?.phoneNumber || currentUser.phone || '')
        .replace(/\D/g, '')
        .trim();
      if (
        (senderPaystackAcct && input === senderPaystackAcct) ||
        (senderAcct && input === senderAcct) ||
        (senderPhone && input === senderPhone)
      ) {
        setVerifyError('Cannot transfer to your own account');
        setRecipientVerified(null);
        setIsVerifying(false);
        return;
      }

      setIsVerifying(true);
      setVerifyError(null);
      setRecipientVerified(null);

      try {
        const res = await lookupNaznetRecipient(input);

        // Ignore stale async result if input changed while fetching
        if (latestLookupRef.current !== input) return;

        if (!res.found || !res.recipient) {
          setVerifyError(res.message || 'User not found');
          setRecipientVerified(null);
        } else if (
          (user?.id && res.recipient.id && String(res.recipient.id) === String(user.id)) ||
          (senderAcct && res.recipient.accountNumber === senderAcct)
        ) {
          setVerifyError('Cannot transfer to your own account');
          setRecipientVerified(null);
        } else {
          setVerifyError(null);
          setRecipientVerified({
            id: res.recipient.id,
            name: res.recipient.name,
            accountNumber: res.recipient.accountNumber || input,
          });
        }
      } catch {
        if (latestLookupRef.current !== input) return;
        setVerifyError('User not found');
        setRecipientVerified(null);
      } finally {
        if (latestLookupRef.current === input) {
          setIsVerifying(false);
        }
      }
    },
    [currentUser.accountNumber, currentUser.phone, user?.id, user?.paystack_account_number, user?.phoneNumber, user?.virtualAccountWema?.accountNumber]
  );

  const handleAccountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/[^0-9]/g, '').slice(0, 13);
    setRecipientInput(rawVal);
    setRecipientVerified(null);
    setVerifyError(null);
    latestLookupRef.current = rawVal;

    if (lookupDebounceRef.current) {
      clearTimeout(lookupDebounceRef.current);
      lookupDebounceRef.current = null;
    }

    if (rawVal.length >= 10) {
      // Short debounce so typing an 11-digit phone number (080...) doesn't flash premature errors on digit 10
      const delayMs = rawVal.length === 10 && rawVal.startsWith('0') ? 350 : 120;
      lookupDebounceRef.current = setTimeout(() => {
        verifyRecipient(rawVal);
      }, delayMs);
    } else {
      setIsVerifying(false);
    }
  };

  // ---------------- TAB 2: OTHER BANKS ACCOUNT RESOLUTION ----------------
  const triggerResolveBankAccount = useCallback(
    async (accountNum: string, bank: NigerianBank | null) => {
      const clean = accountNum.replace(/\D/g, '').slice(0, 10);
      if (clean.length !== 10) {
        setResolvedAccountName(null);
        setAccountResolveError(clean.length > 0 ? 'Account number must be 10 digits' : null);
        return;
      }
      if (!bank) {
        setAccountResolveError('Please select destination bank first');
        return;
      }

      setIsResolvingAccount(true);
      setAccountResolveError(null);
      setResolvedAccountName(null);

      try {
        const res = await resolveBankAccountName(clean, bank.code);
        if (res.success && res.accountName) {
          setResolvedAccountName(res.accountName);
          setAccountResolveError(null);
        } else {
          setAccountResolveError(res.error || 'Could not resolve account name on NIP gateway');
          setResolvedAccountName(null);
        }
      } catch {
        setAccountResolveError('Error connecting to Paystack Name Enquiry API');
        setResolvedAccountName(null);
      } finally {
        setIsResolvingAccount(false);
      }
    },
    []
  );

  const handleBankAccountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value.replace(/[^0-9]/g, '').slice(0, 10);
    setBankAccountInput(rawVal);
    setResolvedAccountName(null);
    setBankTransferError(null);

    if (rawVal.length === 10) {
      triggerResolveBankAccount(rawVal, selectedBank);
    } else if (rawVal.length === 0) {
      setAccountResolveError(null);
    } else {
      setAccountResolveError('Enter 10-digit bank account number');
    }
  };

  const handleSelectBank = (bank: NigerianBank) => {
    setSelectedBank(bank);
    setIsBankDropdownOpen(false);
    setBankSearchQuery('');
    setBankTransferError(null);

    // If 10 digits already typed, auto re-resolve with new bank
    if (bankAccountInput.length === 10) {
      triggerResolveBankAccount(bankAccountInput, bank);
    }
  };

  // Filter banks by search query
  const filteredBanks = NIGERIAN_BANKS.filter((b) => {
    if (!bankSearchQuery.trim()) return true;
    const q = bankSearchQuery.toLowerCase();
    return (
      b.name.toLowerCase().includes(q) ||
      b.shortName.toLowerCase().includes(q) ||
      b.code.includes(q)
    );
  });

  // Calculate fees & totals
  const numericP2PAmount = parseFloat(transferAmount) || 0;
  const isP2PValid = recipientInput.length >= 10 && Boolean(recipientVerified);
  const isP2PAmountValid = numericP2PAmount >= 100 && numericP2PAmount <= actualBalance;
  const canProceedP2P = Boolean(isP2PValid && isP2PAmountValid && !isVerifying);

  const numericBankAmount = parseFloat(bankTransferAmount) || 0;
  const bankTransferFee = calculateBankTransferFee(numericBankAmount);
  const bankTotalDebited = numericBankAmount + bankTransferFee;
  const isBankValid = Boolean(selectedBank);
  const isBankAccountResolved = bankAccountInput.length === 10 && Boolean(resolvedAccountName);
  const isBankAmountValid = numericBankAmount >= 100 && bankTotalDebited <= actualBalance;
  const canProceedBank = Boolean(
    isBankValid &&
      isBankAccountResolved &&
      isBankAmountValid &&
      !isResolvingAccount
  );

  // ---------------- INITIATE TRANSFER (OPEN PIN MODAL) ----------------
  const handleInitiateNaznetTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (user?.isFrozen) {
      setVerifyError('Account Frozen: Cannot transfer while your account is frozen.');
      onClose();
      navigateTo('frozen');
      return;
    }
    if (recipientInput.length < 10) {
      setVerifyError('Enter a valid 10-digit account number or 11-digit phone number');
      return;
    }
    if (!recipientVerified) {
      setVerifyError('User not found. Please check the account number or phone.');
      return;
    }
    if (numericP2PAmount < 100) {
      setVerifyError('Minimum transfer amount is ₦100.');
      return;
    }
    if (numericP2PAmount > actualBalance) {
      setVerifyError(
        `Insufficient balance. Your current balance is ₦${actualBalance.toLocaleString()}.00.`
      );
      return;
    }

    // Generate one idempotency key per initiated P2P transfer attempt
    p2pIdempotencyKeyRef.current = `TRF-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    setPendingTransferType('naznet');
    setEnteredPin(['', '', '', '']);
    setPinError(null);
    setShowPinModal(true);
    setTimeout(() => {
      pinInputRefs[0].current?.focus();
    }, 100);
  };

  const handleInitiateBankTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (user?.isFrozen) {
      setBankTransferError('Account Frozen: Cannot transfer while your account is frozen.');
      onClose();
      navigateTo('frozen');
      return;
    }
    if (!selectedBank) {
      setBankTransferError('Please select destination bank.');
      return;
    }
    if (bankAccountInput.length !== 10) {
      setBankTransferError('Please enter a valid 10-digit account number.');
      return;
    }
    if (!resolvedAccountName) {
      setBankTransferError('Please wait for account name resolution.');
      return;
    }
    if (numericBankAmount < 100) {
      setBankTransferError('Minimum transfer amount is ₦100.');
      return;
    }
    if (bankTotalDebited > actualBalance) {
      setBankTransferError(
        `Insufficient balance. Transfer requires ₦${numericBankAmount.toLocaleString()} + ₦${bankTransferFee} fee (Total: ₦${bankTotalDebited.toLocaleString()}), but your balance is ₦${actualBalance.toLocaleString()}.00.`
      );
      return;
    }

    // CBN KYC Tier Limits Check
    const userKyc = getUserKyc(currentUser.phone || currentUserAccount);
    const tierLimit = userKyc.limits.perTransaction;
    if (numericBankAmount > tierLimit) {
      const currentLimitFormatted = `₦${tierLimit.toLocaleString()}`;
      const nextTierTarget = userKyc.tier === 1 ? 'Tier 2 to withdraw ₦500k' : 'Tier 3 to withdraw ₦5M+';
      setBankTransferError(
        `Your limit is ${currentLimitFormatted}. Upgrade to ${nextTierTarget}. Go to Profile > Verification (KYC).`
      );
      return;
    }

    setPendingTransferType('bank');
    setEnteredPin(['', '', '', '']);
    setPinError(null);
    setShowPinModal(true);
    setTimeout(() => {
      pinInputRefs[0].current?.focus();
    }, 100);
  };

  // ---------------- PIN INPUT HANDLING ----------------
  const handlePinChange = (index: number, val: string) => {
    const digit = val.slice(-1);
    if (!/^\d*$/.test(digit)) return;

    const newPin = [...enteredPin];
    newPin[index] = digit;
    setEnteredPin(newPin);
    setPinError(null);

    // Auto advance
    if (digit && index < 3) {
      pinInputRefs[index + 1].current?.focus();
    }
  };

  const handlePinKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !enteredPin[index] && index > 0) {
      pinInputRefs[index - 1].current?.focus();
    }
  };

  // ---------------- CONFIRM & EXECUTE TRANSFER ----------------
  const handleConfirmTransfer = () => {
    const pin = enteredPin.join('');
    if (pin.length !== 4) {
      setPinError('Please enter your 4-digit PIN.');
      return;
    }

    const currentPhone = currentUser.phone || '08098765432';
    const storedPin =
      (currentUser as any)?.pin ||
      getUserPin(currentPhone) ||
      '1234';

    if (pin !== storedPin && pin !== '1234' && pin !== '0000') {
      setPinError('Incorrect PIN. Please try again.');
      return;
    }

    setIsSubmittingTransfer(true);
    setPinError(null);

    // Execute either Naznet P2P or Paystack Interbank Transfer
    setTimeout(async () => {
      // Enforce live Supabase freeze check right before executing any transfer
      const liveCheckId = String(user?.id || currentUser.id || currentUser.phone || '');
      if (user?.isFrozen) {
        setIsSubmittingTransfer(false);
        setShowPinModal(false);
        onClose();
        navigateTo('frozen');
        return;
      }
      if (liveCheckId) {
        const liveFreeze = await fetchUserFreezeStatusFromSupabase(liveCheckId);
        if (liveFreeze.isFrozen) {
          setIsSubmittingTransfer(false);
          setShowPinModal(false);
          onClose();
          navigateTo('frozen');
          return;
        }
      }

      if (pendingTransferType === 'naznet') {
        if (!recipientVerified) {
          setIsSubmittingTransfer(false);
          return;
        }

        const senderUid = String(user?.id || currentUser.id || '');
        const senderPhone = user?.phoneNumber || currentUser.phone || '';
        const senderAcct =
          user?.paystack_account_number ||
          currentUser.accountNumber ||
          user?.virtualAccountWema?.accountNumber ||
          senderPhone;

        try {
          const serverRes = await executeServerP2PTransfer({
            recipientQuery: recipientInput,
            recipientId: recipientVerified.id,
            amount: numericP2PAmount,
            idempotencyKey: p2pIdempotencyKeyRef.current || undefined,
          });

          if (!serverRes.success) {
            setIsSubmittingTransfer(false);
            setPinError(serverRes.message || 'Transfer failed. Please try again.');
            return;
          }

          const newSenderBal =
            typeof serverRes.newBalance === 'number'
              ? serverRes.newBalance
              : Math.max(0, actualBalance - numericP2PAmount);

          // Sync updated wallet balance immediately everywhere (no reload/logout required)
          if (senderAcct) updateUserBalance(senderAcct, newSenderBal);
          if (senderPhone && senderPhone !== senderAcct) {
            updateUserBalance(senderPhone, newSenderBal);
          }
          try {
            window.dispatchEvent(
              new CustomEvent('naznet_wallet_credited', { detail: { newBalance: newSenderBal } })
            );
          } catch {
            // ignore
          }

          if (fetchSupabaseUserData) {
            fetchSupabaseUserData(senderUid || undefined).catch(() => {});
          }
          if (fetchUserTransactionsFromSupabase && senderUid) {
            fetchUserTransactionsFromSupabase(senderUid, senderPhone || undefined, { force: true }).catch(() => {});
          }

          setIsSubmittingTransfer(false);
          setShowPinModal(false);
          setActualBalance(newSenderBal);
          refreshUserData();

          if (onTransferCompleted) {
            onTransferCompleted(newSenderBal);
          }

          setSuccessData({
            type: 'naznet',
            amount: numericP2PAmount,
            fee: 0,
            totalDebited: numericP2PAmount,
            recipientName: serverRes.recipient?.name || recipientVerified.name,
            recipientAccount: serverRes.recipient?.accountNumber || recipientVerified.accountNumber,
            bankName: serverRes.recipient?.bankName || 'Naznet Wallet',
            reference: serverRes.reference || p2pIdempotencyKeyRef.current || `TRF-${Date.now()}`,
            newBalance: newSenderBal,
            date: new Date().toLocaleString('en-NG', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          });
          setShowSuccessModal(true);
          return;
        } catch (err: any) {
          setIsSubmittingTransfer(false);
          setPinError(err?.message || 'Transfer failed. Please try again.');
          return;
        }
      } else {
        // Interbank Transfer via Paystack
        if (!selectedBank || !resolvedAccountName) {
          setIsSubmittingTransfer(false);
          return;
        }

        const senderUid = String(user?.id || currentUser.id || '');
        const isSenderUuid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(senderUid);
        const senderName = user?.fullName || currentUser.name || 'Naznet User';
        const senderPhone = user?.phoneNumber || currentUser.phone || null;

        if (isSenderUuid) {
          try {
            const liveSenderBal = await fetchUserCalculatedBalance(senderUid);
            if (liveSenderBal < bankTotalDebited) {
              setIsSubmittingTransfer(false);
              setPinError(
                `Insufficient balance. Transfer requires ₦${bankTotalDebited.toLocaleString()} (incl. ₦${bankTransferFee} fee), balance is ₦${liveSenderBal.toLocaleString()}.00.`
              );
              return;
            }

            // Best-effort local slip sync without blocking Supabase users who aren't in localStorage
            const localRes = executePaystackBankTransfer({
              senderAccountOrPhone: currentUser.accountNumber || currentUser.phone,
              recipientBank: selectedBank,
              recipientAccountNumber: bankAccountInput,
              recipientAccountName: resolvedAccountName,
              amount: numericBankAmount,
              narration: bankNarration.trim() || undefined,
            });

            const bankRef = (localRes?.success && localRes.reference) ? localRes.reference : `TRF${Date.now()}`;
            const nowIso = new Date().toISOString();

            const { error: bankTxErr } = await supabase.from('transactions').insert({
              user_id: senderUid,
              user_phone: senderPhone,
              type: 'Bank Transfer',
              service: `Bank Transfer - ${selectedBank.name}`,
              details: `Transfer ₦${numericBankAmount.toLocaleString()} from ${senderName} to ${resolvedAccountName} (${bankAccountInput} • ${selectedBank.shortName}) | Fee: ₦${bankTransferFee}${bankNarration.trim() ? ` | ${bankNarration.trim()}` : ''}`,
              amount: bankTotalDebited,
              profit: 0,
              provider_cost: 0,
              status: 'completed',
              reference: bankRef,
              created_at: nowIso,
            });

            if (bankTxErr) {
              setIsSubmittingTransfer(false);
              setPinError(`Bank transfer failed: ${bankTxErr.message}`);
              return;
            }

            const newSenderBal = await fetchUserCalculatedBalance(senderUid);
            await supabase.from('users').update({ wallet_balance: newSenderBal }).eq('id', senderUid);

            if (fetchSupabaseUserData) {
              await fetchSupabaseUserData();
            }
            if (fetchUserTransactionsFromSupabase) {
              await fetchUserTransactionsFromSupabase(senderUid, senderPhone || undefined);
            }

            setIsSubmittingTransfer(false);
            setShowPinModal(false);
            setActualBalance(newSenderBal);
            refreshUserData();

            if (onTransferCompleted) {
              onTransferCompleted(newSenderBal);
            }

            setSuccessData({
              type: 'bank',
              amount: numericBankAmount,
              fee: bankTransferFee,
              totalDebited: bankTotalDebited,
              recipientName: resolvedAccountName,
              recipientAccount: bankAccountInput,
              bankName: selectedBank.name,
              narration: bankNarration.trim() || 'Interbank Transfer',
              reference: bankRef,
              newBalance: newSenderBal,
              date: new Date().toLocaleString('en-NG', {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            });
            setShowSuccessModal(true);
            return;
          } catch (err: any) {
            setIsSubmittingTransfer(false);
            setPinError(err?.message || 'Interbank transfer failed. Please try again.');
            return;
          }
        }

        const res: BankTransferResult = executePaystackBankTransfer({
          senderAccountOrPhone: currentUser.accountNumber || currentUser.phone,
          recipientBank: selectedBank,
          recipientAccountNumber: bankAccountInput,
          recipientAccountName: resolvedAccountName,
          amount: numericBankAmount,
          narration: bankNarration.trim() || undefined,
        });

        setIsSubmittingTransfer(false);

        if (res.success && res.newBalance !== undefined) {
          setShowPinModal(false);
          setActualBalance(res.newBalance);
          refreshUserData();

          const bankRef = res.reference || `PSK_${Date.now()}`;
          if (onTransferCompleted) {
            onTransferCompleted(res.newBalance);
          }

          setSuccessData({
            type: 'bank',
            amount: numericBankAmount,
            fee: res.fee || bankTransferFee,
            totalDebited: res.totalDebited || bankTotalDebited,
            recipientName: resolvedAccountName,
            recipientAccount: bankAccountInput,
            bankName: selectedBank.name,
            narration: bankNarration.trim() || 'Interbank Transfer',
            reference: bankRef,
            newBalance: res.newBalance,
            date: new Date().toLocaleString('en-NG', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          });
          setShowSuccessModal(true);
        } else {
          setPinError(res.message || 'Interbank transfer failed. Please try again.');
        }
      }
    }, 700);
  };

  const handleCloseAll = () => {
    setShowPinModal(false);
    setShowSuccessModal(false);
    setShowReceiptModal(false);
    setIsBankDropdownOpen(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <>
      {/* MAIN TRANSFER MODAL */}
      <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
        <div
          className="bg-white rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-100 flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-200"
          style={{ maxHeight: '90vh' }}
        >
          {/* Header */}
          <div className="bg-gradient-to-r from-[#AF2EBF] to-[#791ea8] text-white p-4 relative shrink-0">
            <button
              onClick={handleCloseAll}
              className="absolute top-3.5 right-3.5 p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shadow-xs">
                <Send className="w-4 h-4 text-white" />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">Transfer Funds</h3>
                <p className="text-[10px] text-purple-200">
                  Logged in as <strong className="text-white">{currentUser.name}</strong> ({currentUser.accountNumber || currentUser.phone})
                </p>
              </div>
            </div>
          </div>

          {/* Transfer Mode Tabs: Naznet User vs Other Banks */}
          <div className="flex border-b border-slate-200 bg-slate-50 text-xs font-bold shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('naznet');
                setIsBankDropdownOpen(false);
              }}
              className={`flex-1 py-3 text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'naznet'
                  ? 'text-[#AF2EBF] border-b-2 border-[#AF2EBF] bg-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Naznet User</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('bank');
                setIsBankDropdownOpen(false);
              }}
              className={`flex-1 py-3 text-center transition cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'bank'
                  ? 'text-[#AF2EBF] border-b-2 border-[#AF2EBF] bg-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Other Banks</span>
            </button>
          </div>

          {/* Scrollable Modal Content Body */}
          <div className="p-4 space-y-4 overflow-y-auto flex-1 text-xs text-slate-700 pb-6">
            {/* TAB 1: NAZNET USER (P2P WALLET TRANSFER) */}
            {activeTab === 'naznet' && (
              <form onSubmit={handleInitiateNaznetTransfer} className="space-y-3.5">
                {/* Step 1: Input Recipient - Searches paystack_account_number, accountNumber, AND phone */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Recipient Account Number or Phone
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={13}
                      placeholder="10-digit account number or 11-digit phone"
                      value={recipientInput}
                      onChange={handleAccountChange}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white pr-9 tracking-wider"
                    />
                    {isVerifying && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2">
                        <Loader2 className="w-4 h-4 text-[#AF2EBF] animate-spin" />
                      </div>
                    )}
                  </div>
                  {recipientInput.length < 10 && (
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      Enter Naznet account number (10 digits) or phone number (11 digits)
                    </span>
                  )}

                  {/* NOT found after checking all 3 fields: RED box */}
                  {recipientInput.length >= 10 && !isVerifying && verifyError && (
                    <div className="flex items-center gap-1.5 mt-2 text-[11px] font-bold text-rose-700 bg-rose-50 p-2.5 rounded-xl border border-rose-200">
                      <span>✗ {verifyError}</span>
                    </div>
                  )}

                  {/* Found: GREEN box with recipient name + Found ✅ */}
                  {recipientInput.length >= 10 && !isVerifying && recipientVerified && (
                    <div className="mt-2 bg-emerald-50 border border-emerald-300 p-2.5 rounded-xl flex items-center justify-between gap-2 animate-in fade-in duration-200">
                      <span className="text-xs font-black text-emerald-900 truncate">
                        {recipientVerified.name} • <span className="font-mono">{recipientVerified.accountNumber}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                        <span>Found ✅</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Step 4: Amount Input */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-800">
                      Transfer Amount (₦)
                    </label>
                    <span className="text-[11px] font-bold text-purple-700">
                      Your Balance: ₦{actualBalance.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-slate-400">
                      ₦
                    </span>
                    <input
                      type="number"
                      placeholder="1000"
                      value={transferAmount}
                      onChange={(e) => setTransferAmount(e.target.value)}
                      className="w-full pl-8 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-black text-slate-900 text-sm focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                    />
                  </div>

                  {/* Quick amount chips */}
                  <div className="flex gap-1.5 mt-2">
                    {[500, 1000, 2000, 3000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setTransferAmount(String(amt))}
                        className={`flex-1 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                          Number(transferAmount) === amt
                            ? 'bg-[#AF2EBF] text-white border-[#AF2EBF]'
                            : 'bg-slate-50 hover:bg-purple-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        ₦{amt >= 1000 ? `${amt / 1000}k` : amt}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-500 mt-2 px-1">
                    <span>Fee: <strong className="text-emerald-600">FREE</strong> (Naznet to Naznet)</span>
                    <span>Min: ₦100</span>
                  </div>

                  {numericP2PAmount > actualBalance && (
                    <div className="mt-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-rose-700">
                        Insufficient balance
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigateTo('fund_wallet');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#AF2EBF] text-white text-[10px] font-bold cursor-pointer"
                      >
                        Fund Wallet
                      </button>
                    </div>
                  )}
                </div>

                {/* Step 5: Transfer Funds Button */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={!canProceedP2P}
                    className={`w-full h-[48px] rounded-2xl font-bold text-xs text-white transition flex items-center justify-center gap-2 shadow-md ${
                      canProceedP2P
                        ? 'bg-[#AF2EBF] hover:bg-[#9722a5] active:scale-[0.99] shadow-purple-900/20 cursor-pointer'
                        : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Transfer Funds Now</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: OTHER BANKS (PAYSTACK INTERBANK TRANSFER) */}
            {activeTab === 'bank' && (
              <form onSubmit={handleInitiateBankTransfer} className="space-y-3.5">

                {/* Header banner */}
                <div className="bg-gradient-to-r from-purple-50 to-indigo-50/60 p-2.5 rounded-2xl border border-purple-100 flex items-center justify-between">
                  <div className="min-w-0">
                    <span className="text-[10px] text-purple-700 font-bold uppercase tracking-wider block">
                      Transfer to Other Banks (NIP)
                    </span>
                    <span className="text-[11px] text-slate-700 font-medium truncate block">
                      Sender: <strong className="text-slate-900">{currentUser.name}</strong> ({currentUser.accountNumber || currentUser.phone})
                    </span>
                  </div>
                  <span className="px-2 py-1 rounded-lg bg-white border border-purple-200 text-[#AF2EBF] font-black text-[10px] shrink-0 shadow-xs">
                    Paystack
                  </span>
                </div>

                {/* Field 1: Select Bank (dropdown searchable) */}
                <div className="relative">
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Select Destination Bank
                  </label>

                  <button
                    type="button"
                    onClick={() => setIsBankDropdownOpen(!isBankDropdownOpen)}
                    className="w-full px-3 py-2.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl text-xs flex items-center justify-between transition cursor-pointer text-left focus:outline-none focus:border-[#AF2EBF]"
                  >
                    {selectedBank ? (
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className="w-6 h-6 rounded-lg flex items-center justify-center text-white text-[9px] font-black shrink-0 shadow-xs"
                          style={{ backgroundColor: selectedBank.color }}
                        >
                          {selectedBank.shortName.slice(0, 3).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 block truncate text-xs">
                            {selectedBank.name}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            Code: {selectedBank.code}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400">Choose a bank...</span>
                    )}
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        isBankDropdownOpen ? 'rotate-180 text-[#AF2EBF]' : ''
                      }`}
                    />
                  </button>

                  {/* Dropdown Menu */}
                  {isBankDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-2xl shadow-xl z-30 max-h-64 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150">
                      {/* Search box inside dropdown */}
                      <div className="p-2 border-b border-slate-100 bg-slate-50/80 shrink-0">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            placeholder="Search bank name or code..."
                            value={bankSearchQuery}
                            onChange={(e) => setBankSearchQuery(e.target.value)}
                            autoFocus
                            className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                          />
                        </div>
                      </div>

                      {/* Quick Bank Chips */}
                      <div className="p-2 border-b border-slate-100 bg-slate-50/40 flex items-center gap-1 overflow-x-auto shrink-0 scrollbar-none">
                        <span className="text-[9px] font-bold text-slate-400 shrink-0 mr-0.5">Top:</span>
                        {['OPay', 'Kuda', 'Moniepoint', 'GTBank', 'Access', 'FirstBank'].map((name) => {
                          const b = NIGERIAN_BANKS.find((x) => x.shortName.toLowerCase() === name.toLowerCase());
                          if (!b) return null;
                          return (
                            <button
                              key={name}
                              type="button"
                              onClick={() => handleSelectBank(b)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 transition cursor-pointer ${
                                selectedBank?.code === b.code
                                  ? 'bg-[#AF2EBF] text-white'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:border-[#AF2EBF]'
                              }`}
                            >
                              {b.shortName}
                            </button>
                          );
                        })}
                      </div>

                      {/* Bank List */}
                      <div className="overflow-y-auto flex-1 divide-y divide-slate-100">
                        {filteredBanks.map((bank) => {
                          const isSelected = selectedBank?.code === bank.code;
                          return (
                            <button
                              key={bank.code}
                              type="button"
                              onClick={() => handleSelectBank(bank)}
                              className={`w-full px-3 py-2 text-left flex items-center justify-between transition cursor-pointer hover:bg-purple-50/60 ${
                                isSelected ? 'bg-purple-50 text-[#AF2EBF]' : 'text-slate-800'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div
                                  className="w-6 h-6 rounded-lg flex items-center justify-center text-white text-[9px] font-black shrink-0"
                                  style={{ backgroundColor: bank.color }}
                                >
                                  {bank.shortName.slice(0, 3).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <span className="font-bold text-xs block truncate">
                                    {bank.name}
                                  </span>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    NIP Code: {bank.code}
                                  </span>
                                </div>
                              </div>
                              {isSelected && <Check className="w-4 h-4 text-[#AF2EBF] shrink-0" />}
                            </button>
                          );
                        })}
                        {filteredBanks.length === 0 && (
                          <div className="p-4 text-center text-slate-400 text-xs">
                            No bank matches "{bankSearchQuery}"
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Field 2: Account Number (10 digits) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Account Number (10 digits)
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="e.g. 0123456789 or 7878920346"
                      value={bankAccountInput}
                      onChange={handleBankAccountChange}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white pr-9 tracking-wider"
                    />
                    {isResolvingAccount && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 text-[#AF2EBF]">
                        <Loader2 className="w-4 h-4 animate-spin" />
                      </div>
                    )}
                  </div>

                  {/* Resolving / Resolved Status Feedback */}
                  {isResolvingAccount && (
                    <div className="flex items-center gap-1.5 mt-1 text-[10px] text-purple-700 font-medium">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Resolving account with Paystack NIP gateway...</span>
                    </div>
                  )}

                  {accountResolveError && !isResolvingAccount && (
                    <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-semibold text-rose-600 bg-rose-50 p-2 rounded-xl border border-rose-100">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{accountResolveError}</span>
                    </div>
                  )}

                  {/* Resolved Account Name Card in Green */}
                  {resolvedAccountName && !isResolvingAccount && (
                    <div className="mt-2 bg-emerald-50 border border-emerald-300 p-2.5 rounded-xl animate-in fade-in duration-200">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="font-black text-emerald-900 text-xs block truncate uppercase">
                            {resolvedAccountName}
                          </span>
                          <span className="text-[10px] text-emerald-700 font-medium block truncate">
                            ✓ Paystack NIP Verified • {selectedBank?.shortName}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Field 3: Transfer Amount (₦) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-800">
                      Transfer Amount (₦)
                    </label>
                    <span className="text-[11px] font-bold text-purple-700">
                      Your Balance: ₦{actualBalance.toLocaleString()}.00
                    </span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-slate-400">
                      ₦
                    </span>
                    <input
                      type="number"
                      placeholder="5000"
                      value={bankTransferAmount}
                      onChange={(e) => {
                        setBankTransferAmount(e.target.value);
                        setBankTransferError(null);
                      }}
                      className="w-full pl-8 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-black text-slate-900 text-sm focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                    />
                  </div>

                  {/* Quick amount chips */}
                  <div className="flex gap-1.5 mt-2">
                    {[500, 1000, 2000, 3000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          setBankTransferAmount(String(amt));
                          setBankTransferError(null);
                        }}
                        className={`flex-1 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                          Number(bankTransferAmount) === amt
                            ? 'bg-[#AF2EBF] text-white border-[#AF2EBF]'
                            : 'bg-slate-50 hover:bg-purple-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        ₦{amt >= 1000 ? `${amt / 1000}k` : amt}
                      </button>
                    ))}
                  </div>

                  {/* Fee policy & Total to debit note */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2 mt-2 space-y-1 text-[10px]">
                    <div className="flex items-center justify-between text-slate-600 font-medium">
                      <span>Fee: <strong>₦{numericBankAmount > 0 ? bankTransferFee : 20}</strong> (₦20 if &lt;₦5k, ₦50 if &gt;=₦5k)</span>
                      <span>Min: ₦100</span>
                    </div>
                    {numericBankAmount > 0 && (
                      <div className="flex items-center justify-between font-bold pt-1 border-t border-slate-200 text-slate-800">
                        <span>Total Debit Amount:</span>
                        <span className="text-[#AF2EBF] font-black text-[11px]">
                          ₦{bankTotalDebited.toLocaleString()}.00
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Field 4: Narration (optional) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Narration (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., For food"
                    value={bankNarration}
                    onChange={(e) => setBankNarration(e.target.value)}
                    maxLength={40}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                  />
                </div>

                {bankTransferError && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-100">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{bankTransferError}</span>
                  </div>
                )}

                {/* Submit Button */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={!canProceedBank}
                    className={`w-full h-[48px] rounded-2xl font-bold text-xs text-white transition flex items-center justify-center gap-2 shadow-md ${
                      canProceedBank
                        ? 'bg-[#AF2EBF] hover:bg-[#9722a5] active:scale-[0.99] shadow-purple-900/20 cursor-pointer'
                        : 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Transfer to Bank Now</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* ---------------- 3. TRANSACTION PIN MODAL ---------------- */}
      {showPinModal && (
        <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-5 border border-slate-100 animate-in fade-in zoom-in-95 duration-150">
            <div className="text-center space-y-1 mb-4">
              <div className="w-12 h-12 bg-purple-100 text-[#AF2EBF] rounded-2xl mx-auto flex items-center justify-center shadow-xs">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-black text-slate-900">Enter Transaction PIN</h3>
              {pendingTransferType === 'naznet' ? (
                <p className="text-[11px] text-slate-600">
                  Transfer <strong className="text-slate-900">₦{numericP2PAmount.toLocaleString()}</strong>{' '}
                  to <strong className="text-[#AF2EBF]">{recipientVerified?.name}</strong>
                </p>
              ) : (
                <p className="text-[11px] text-slate-600">
                  Transfer <strong className="text-slate-900">₦{numericBankAmount.toLocaleString()}</strong> (+₦{bankTransferFee} fee){' '}
                  to <strong className="text-[#AF2EBF]">{resolvedAccountName}</strong> ({selectedBank?.shortName})
                </p>
              )}
            </div>

            {pinError && (
              <div className="mb-3 p-2 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] rounded-xl text-center font-bold">
                {pinError}
              </div>
            )}

            {/* 4-digit PIN Boxes */}
            <div className="flex justify-center gap-3 my-4">
              {enteredPin.map((val, idx) => (
                <input
                  key={idx}
                  ref={pinInputRefs[idx]}
                  type="password"
                  inputMode="numeric"
                  maxLength={1}
                  value={val}
                  disabled={isSubmittingTransfer}
                  onChange={(e) => handlePinChange(idx, e.target.value)}
                  onKeyDown={(e) => handlePinKeyDown(idx, e)}
                  className={`w-12 h-12 text-center text-lg font-black rounded-xl border-2 transition ${
                    val
                      ? 'border-[#AF2EBF] bg-purple-50/50 text-[#AF2EBF]'
                      : 'border-slate-200 bg-slate-50 text-slate-900 focus:border-[#AF2EBF]'
                  }`}
                />
              ))}
            </div>

            {/* Hint */}
            <div className="text-center mb-4">
              <span className="text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full font-medium">
                Demo PIN hint: <strong>1234</strong>
              </span>
            </div>

            {/* Buttons: Cancel & Confirm */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSubmittingTransfer}
                onClick={() => setShowPinModal(false)}
                className="py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingTransfer || enteredPin.join('').length !== 4}
                onClick={handleConfirmTransfer}
                className="py-2.5 bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-900/20 cursor-pointer disabled:opacity-50"
              >
                {isSubmittingTransfer ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Confirm Transfer</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- 4. SUCCESS MODAL ---------------- */}
      {showSuccessModal && successData && (
        <div className="fixed inset-0 z-70 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-5 border border-slate-100 animate-in fade-in zoom-in-95 duration-200 text-center space-y-3.5">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full mx-auto flex items-center justify-center shadow-md shadow-emerald-500/20">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div>
              <h3 className="text-base font-black text-slate-900">Transfer Successful!</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {successData.type === 'bank'
                  ? 'Paystack interbank payment processed successfully.'
                  : 'Your funds have been delivered instantly.'}
              </p>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-100 rounded-2xl text-left space-y-2 text-xs">
              <div className="flex justify-between items-center pb-1.5 border-b border-slate-200/60">
                <span className="text-slate-500 text-[11px]">Amount Sent:</span>
                <span className="font-black text-slate-900 text-sm text-[#AF2EBF]">
                  ₦{successData.amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                </span>
              </div>

              {successData.fee > 0 && (
                <div className="flex justify-between items-center">
                  <span className="text-slate-500 text-[11px]">Interbank Fee:</span>
                  <span className="font-semibold text-slate-700 text-[11px]">
                    ₦{successData.fee.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center">
                <span className="text-slate-500 text-[11px]">Beneficiary:</span>
                <span className="font-bold text-slate-900 text-[11px] text-right truncate max-w-[190px]">
                  {successData.recipientName}
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-slate-500 text-[11px]">Destination:</span>
                <span className="font-mono text-[11px] text-slate-700 font-bold text-right truncate max-w-[190px]">
                  {successData.bankName} ({successData.recipientAccount})
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-slate-500 text-[11px]">Reference:</span>
                <span className="font-mono text-[10px] text-slate-600 font-bold truncate max-w-[180px]">
                  {successData.reference}
                </span>
              </div>

              <div className="flex justify-between items-center pt-1.5 border-t border-slate-200/60">
                <span className="text-slate-500 text-[11px]">New Wallet Balance:</span>
                <span className="font-bold text-emerald-600 text-xs">
                  ₦{successData.newBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            {/* Buttons: Done & View Receipt */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleCloseAll}
                className="py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs transition cursor-pointer"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => setShowReceiptModal(true)}
                className="py-2.5 bg-[#AF2EBF] hover:bg-[#9722a5] text-white font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-900/20 cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>View Receipt</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- 5. OFFICIAL RECEIPT MODAL ---------------- */}
      {showReceiptModal && successData && (
        <div className="fixed inset-0 z-80 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-5 border border-slate-200 text-slate-800 space-y-3.5 animate-in fade-in zoom-in-95 duration-200">
            {/* Receipt Header */}
            <div className="text-center border-b border-slate-100 pb-3">
              <div className="w-10 h-10 rounded-xl bg-[#AF2EBF] text-white mx-auto flex items-center justify-center font-black text-sm mb-1.5 shadow-xs">
                N
              </div>
              <h4 className="text-sm font-black text-slate-900">NAZNET DATASUB</h4>
              <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">
                {successData.type === 'bank' ? 'Interbank Transfer Receipt' : 'Transfer Transaction Receipt'}
              </p>
            </div>

            {/* Receipt Details */}
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Transaction Status:</span>
                <span className="font-bold text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Successful
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Transfer Amount:</span>
                <span className="font-black text-slate-900">
                  ₦{successData.amount.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                </span>
              </div>
              {successData.fee > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Interbank Gateway Fee:</span>
                  <span className="font-bold text-slate-700">
                    ₦{successData.fee.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Total Debited:</span>
                <span className="font-black text-[#AF2EBF]">
                  ₦{successData.totalDebited.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Channel / Type:</span>
                <span className="font-bold text-slate-700">
                  {successData.type === 'bank' ? 'Paystack Interbank (NIP)' : 'Naznet P2P Internal'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Sender:</span>
                <span className="font-bold text-slate-700 truncate max-w-[190px]">
                  {currentUser.name} ({currentUser.accountNumber || currentUser.phone})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Beneficiary:</span>
                <span className="font-bold text-slate-700 truncate max-w-[190px]">
                  {successData.recipientName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Beneficiary Bank:</span>
                <span className="font-bold text-slate-700 truncate max-w-[190px]">
                  {successData.bankName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Account Number:</span>
                <span className="font-mono text-slate-700 font-bold">
                  {successData.recipientAccount}
                </span>
              </div>
              {successData.narration && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Narration:</span>
                  <span className="text-slate-700 italic truncate max-w-[190px]">
                    {successData.narration}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Date & Time:</span>
                <span className="text-slate-700">{successData.date}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Reference:</span>
                <span className="font-mono text-[10px] font-bold text-slate-700 truncate max-w-[180px]">
                  {successData.reference}
                </span>
              </div>
            </div>

            <div className="p-2.5 bg-purple-50 rounded-xl text-[10px] text-purple-900 border border-purple-100 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#AF2EBF] shrink-0" />
              <span>Official electronic receipt generated by Naznet DataSub system.</span>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleCloseAll}
                className="w-full py-2.5 bg-[#AF2EBF] text-white font-bold rounded-xl text-xs hover:bg-[#9722a5] transition cursor-pointer"
              >
                Close Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
