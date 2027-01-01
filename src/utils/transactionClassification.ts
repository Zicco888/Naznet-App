import type { Transaction, TransactionDirection } from '../types';

export type CanonicalTxKind =
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'WALLET_SWAP'
  | 'EASYBUY_PAYMENT'
  | 'EASYBUY_CREDIT'
  | 'DATA'
  | 'AIRTIME'
  | 'CABLE'
  | 'ELECTRICITY'
  | 'WATER'
  | 'EXAM'
  | 'DEPOSIT'
  | 'REFUND'
  | 'WITHDRAWAL'
  | 'BANK_TRANSFER'
  | 'REFERRAL_BONUS'
  | 'INVOICE'
  | 'SHOP_ORDER';

export interface ClassifiedTransaction {
  kind: CanonicalTxKind;
  direction: TransactionDirection;
  isCredit: boolean;
  label: string;
  category: string;
  title: string;
  subtitle: string;
  isSwap: boolean;
  swapDirection: 'vtu_to_easybuy' | 'easybuy_to_vtu' | null;
  fromWallet: string | null;
  toWallet: string | null;
  isTransfer: boolean;
  isEasyBuy: boolean;
  isShopOrder: boolean;
  isInvoice: boolean;
  isVtu: boolean;
  senderName: string;
  receiverName: string;
  note: string;
}

function cleanPersonName(raw: string): string {
  return String(raw || '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s*\|.*$/, '')
    .replace(/\s*-\s*Shop Order$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripOrderSuffix(raw: string): string {
  return String(raw || '').replace(/\s*-\s*Shop Order$/i, '').trim();
}

export function extractSwapInfo(tx: {
  type?: string;
  service?: string;
  title?: string;
  details?: string;
  description?: string;
  direction?: string;
  metadata?: Record<string, any>;
}): {
  swapDirection: 'vtu_to_easybuy' | 'easybuy_to_vtu';
  fromWallet: string;
  toWallet: string;
} {
  const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const metaDir = String(meta.swap_direction || meta.direction || '').trim().toLowerCase();
  const typeLow = String(tx.type || '').trim().toLowerCase();
  const topDir = String(tx.direction || '').trim().toUpperCase();
  const blob = `${tx.service || ''} ${tx.title || ''} ${tx.details || ''} ${tx.description || ''}`.toLowerCase();

  let swapDirection: 'vtu_to_easybuy' | 'easybuy_to_vtu' = 'vtu_to_easybuy';
  if (
    metaDir === 'easybuy_to_vtu' ||
    typeLow === 'wallet_swap_in' ||
    (metaDir === '' && topDir === 'CREDIT') ||
    /easybuy\s*(?:→|->|to)\s*vtu/.test(blob)
  ) {
    swapDirection = 'easybuy_to_vtu';
  } else if (
    metaDir === 'vtu_to_easybuy' ||
    typeLow === 'wallet_swap_out' ||
    (metaDir === '' && topDir === 'DEBIT') ||
    /vtu\s*(?:→|->|to)\s*easybuy/.test(blob)
  ) {
    swapDirection = 'vtu_to_easybuy';
  }

  return {
    swapDirection,
    fromWallet: swapDirection === 'vtu_to_easybuy' ? 'VTU Wallet' : 'EasyBuy Wallet',
    toWallet: swapDirection === 'vtu_to_easybuy' ? 'EasyBuy Wallet' : 'VTU Wallet',
  };
}

export function extractTransferParties(tx: {
  service?: string;
  title?: string;
  details?: string;
  description?: string;
  sender?: string;
  recipient?: string;
  metadata?: Record<string, any>;
}): { senderName: string; receiverName: string; note: string; senderUid: string; receiverUid: string } {
  const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const details = String(tx.details || tx.description || '');
  const svc = stripOrderSuffix(String(tx.service || tx.title || ''));

  let senderName = String(meta.sender_name || tx.sender || '').trim();
  let receiverName = String(meta.receiver_name || tx.recipient || '').trim();
  let note = String(meta.note || '').trim();
  const senderUid = String(meta.sender_uid || '').trim();
  const receiverUid = String(meta.receiver_uid || '').trim();

  if (!senderName) {
    const mFrom = `${svc} ${details}`.match(/transfer\s+in\s*(?:from|-)\s*([^|(\n]+)/i)
      || details.match(/received\s+(?:₦[\d,.]+\s+)?from\s+([^|(\n]+)/i);
    if (mFrom?.[1]) senderName = cleanPersonName(mFrom[1]);
  }
  if (!receiverName) {
    const mTo = `${svc} ${details}`.match(/transfer\s+out\s*(?:to|-)\s*([^|(\n]+)/i)
      || details.match(/transfer(?:red)?\s+(?:₦[\d,.]+\s+)?to\s+([^|(\n]+)/i);
    if (mTo?.[1]) receiverName = cleanPersonName(mTo[1]);
  }
  if (!note) {
    const mNote = details.match(/Note:\s*([^|\n]+)/i);
    if (mNote?.[1]) note = mNote[1].trim();
  }

  return {
    senderName: cleanPersonName(senderName),
    receiverName: cleanPersonName(receiverName),
    note,
    senderUid,
    receiverUid,
  };
}

export function extractEasyBuyShortTitle(tx: {
  reference?: string;
  service?: string;
  title?: string;
  details?: string;
  description?: string;
  metadata?: Record<string, any>;
}): string {
  const ref = String(tx.reference || '').toUpperCase();
  const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const blob = `${tx.service || ''} ${tx.title || ''} ${tx.details || ''} ${tx.description || ''}`;
  const isPartial = Boolean(meta.is_partial) || /partial/i.test(blob);
  const weekNum = meta.week_number || blob.match(/week\s*(\d+)/i)?.[1];

  if (ref.startsWith('EB-DOWN-') || /down\s*payment|first\s*deposit/i.test(blob)) {
    return 'EasyBuy - First Deposit';
  }
  if (weekNum) {
    return isPartial
      ? `EasyBuy - Week ${weekNum} Partial`
      : `EasyBuy - Week ${weekNum} Payment`;
  }
  if (/full\s+remaining/i.test(blob)) {
    return 'EasyBuy - Full Payment';
  }
  if (/admin\s*credit/i.test(blob)) {
    return 'EasyBuy Wallet Credit';
  }
  return 'EasyBuy Payment';
}

export function classifyTransactionRecord(tx: Partial<Transaction> & { description?: string }): ClassifiedTransaction {
  const rawType = String(tx.type || '').trim();
  const typeLow = rawType.toLowerCase();
  const typeUp = rawType.toUpperCase();
  const catLow = String(tx.category || '').trim().toLowerCase();
  const refUp = String(tx.reference || tx.referenceId || '').trim().toUpperCase();
  const svcClean = stripOrderSuffix(String(tx.service || ''));
  const titleClean = stripOrderSuffix(String(tx.title || ''));
  const svcLow = svcClean.toLowerCase();
  const detRaw = String(tx.details || tx.description || '').trim();
  const detLow = detRaw.toLowerCase();
  const meta = tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {};
  const explicitDirRaw = String(tx.direction || '').trim().toUpperCase();
  const explicitDir: TransactionDirection | null =
    explicitDirRaw === 'CREDIT' || explicitDirRaw === 'DEBIT'
      ? (explicitDirRaw as TransactionDirection)
      : null;

  const parties = extractTransferParties({
    service: svcClean,
    title: titleClean,
    details: detRaw,
    sender: tx.sender,
    recipient: tx.recipient,
    metadata: meta,
  });

  // 1. WALLET SWAP (checked FIRST so NZ-SWP-* or swap rows can NEVER become Shop Orders)
  const isSwap =
    refUp.startsWith('NZ-SWP-') ||
    typeUp === 'WALLET_SWAP' ||
    typeLow === 'wallet_swap' ||
    typeLow === 'wallet_swap_in' ||
    typeLow === 'wallet_swap_out' ||
    catLow === 'swap' ||
    catLow === 'wallet_swap' ||
    meta.swap_kind === 'wallet_swap' ||
    svcLow.includes('wallet swap') ||
    titleClean.toLowerCase().includes('wallet swap');

  if (isSwap) {
    const swap = extractSwapInfo({
      type: rawType,
      service: svcClean,
      title: titleClean,
      details: detRaw,
      direction: explicitDir || undefined,
      metadata: meta,
    });
    const isCredit = swap.swapDirection === 'easybuy_to_vtu';
    const shortTitle =
      swap.swapDirection === 'vtu_to_easybuy'
        ? 'Wallet Swap VTU to EasyBuy'
        : 'Wallet Swap EasyBuy to VTU';
    const subtitle = parties.note
      ? `${parties.note} • ${tx.reference || ''}`.replace(/\s*•\s*$/, '')
      : `1:1 Instant Swap • ₦0 Fee`;
    return {
      kind: 'WALLET_SWAP',
      direction: isCredit ? 'CREDIT' : 'DEBIT',
      isCredit,
      label: 'Wallet Swap',
      category: 'swap',
      title: shortTitle,
      subtitle,
      isSwap: true,
      swapDirection: swap.swapDirection,
      fromWallet: swap.fromWallet,
      toWallet: swap.toWallet,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: parties.note,
    };
  }

  // 2. TRANSFER IN / TRANSFER OUT (checked BEFORE Shop Orders so NZ-TRF-* is NEVER hijacked!)
  const isTransferRef = refUp.startsWith('NZ-TRF-') || refUp.startsWith('TRF-');
  const isTransferInSignal =
    typeUp === 'TRANSFER_IN' ||
    typeLow === 'transfer_in' ||
    meta.direction === 'in' ||
    (isTransferRef && (svcLow.includes('transfer in') || svcLow.includes('received') || detLow.includes('transfer in from') || detLow.startsWith('received '))) ||
    (typeLow === 'naznet p2p' && (svcLow.includes('received') || detLow.startsWith('received')));

  const isTransferOutSignal =
    typeUp === 'TRANSFER_OUT' ||
    typeLow === 'transfer_out' ||
    meta.direction === 'out' ||
    (isTransferRef && !isTransferInSignal) ||
    typeLow === 'p2p_transfer' ||
    typeLow === 'naznet p2p' ||
    (typeLow === 'transfer' && catLow !== 'bank_transfer') ||
    svcLow.includes('naznet account transfer') ||
    svcLow.includes('transfer out');

  if (isTransferInSignal) {
    const senderLabel = parties.senderName || 'Naznet User';
    const uidBit = parties.senderUid ? `UID: ${parties.senderUid}` : '';
    const subtitle = [uidBit, parties.note].filter(Boolean).join(' • ') || 'Naznet Wallet Transfer';
    return {
      kind: 'TRANSFER_IN',
      direction: 'CREDIT',
      isCredit: true,
      label: 'Transfer',
      category: 'transfer',
      title: `Transfer In - ${senderLabel}`,
      subtitle,
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: true,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: senderLabel,
      receiverName: parties.receiverName,
      note: parties.note,
    };
  }

  if (isTransferOutSignal) {
    const receiverLabel = parties.receiverName || 'Naznet User';
    const uidBit = parties.receiverUid ? `UID: ${parties.receiverUid}` : '';
    const subtitle = [uidBit, parties.note].filter(Boolean).join(' • ') || 'Naznet Wallet Transfer';
    return {
      kind: 'TRANSFER_OUT',
      direction: 'DEBIT',
      isCredit: false,
      label: 'Transfer',
      category: 'transfer',
      title: `Transfer Out - ${receiverLabel}`,
      subtitle,
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: true,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: parties.senderName,
      receiverName: receiverLabel,
      note: parties.note,
    };
  }

  // 3. EASYBUY PAYMENTS / CREDITS (checked BEFORE Shop Orders so EB-* is NEVER a Shop Order!)
  const isEasyBuyCredit =
    typeUp === 'EASYBUY_ADMIN_CREDIT' ||
    typeLow === 'easybuy_admin_credit' ||
    (refUp.startsWith('EB-CR-') || (catLow === 'easybuy' && explicitDir === 'CREDIT'));

  if (isEasyBuyCredit) {
    return {
      kind: 'EASYBUY_CREDIT',
      direction: 'CREDIT',
      isCredit: true,
      label: 'EasyBuy',
      category: 'easybuy',
      title: 'EasyBuy Wallet Credit',
      subtitle: parties.note || String(meta.order_id || 'EasyBuy Balance Top-Up'),
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: true,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: parties.note,
    };
  }

  const isEasyBuyPayment =
    refUp.startsWith('EB-AUTO-') ||
    refUp.startsWith('EB-DOWN-') ||
    refUp.startsWith('EB-PAY-') ||
    typeUp === 'EASYBUY_PAYMENT' ||
    typeLow === 'easybuy_installment_payment' ||
    typeLow === 'easybuy_partial_payment' ||
    typeLow === 'easybuy_down_payment' ||
    typeLow === 'easybuy_payment' ||
    catLow === 'easybuy' ||
    svcLow.startsWith('easybuy ');

  if (isEasyBuyPayment) {
    const ebTitle = extractEasyBuyShortTitle({
      reference: refUp,
      service: svcClean,
      title: titleClean,
      details: detRaw,
      metadata: meta,
    });
    const orderCode = String(meta.order_id || detRaw.match(/\bEB-ORD-[A-Z0-9]+\b/i)?.[0] || '').trim();
    const product = String(meta.product_name || '').trim();
    const subtitle = [product, orderCode].filter(Boolean).join(' • ') || 'EasyBuy Installment';
    return {
      kind: 'EASYBUY_PAYMENT',
      direction: 'DEBIT',
      isCredit: false,
      label: 'EasyBuy',
      category: 'easybuy',
      title: ebTitle,
      subtitle,
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: true,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 4. REFUNDS (Escrow Refund / VTU Refund)
  const isSellerRefund =
    typeLow === 'seller_escrow_refund' ||
    refUp.startsWith('REFUND-SELLER-') ||
    refUp.startsWith('CANCEL-SELLER-');
  const isRefund =
    !isSellerRefund &&
    (typeUp === 'REFUND' ||
      typeUp === 'ESCROW_REFUND' ||
      typeLow.includes('refund') ||
      svcLow.includes('escrow refund') ||
      (refUp.startsWith('REFUND-') && tx.isCredit !== false));

  if (isRefund) {
    return {
      kind: 'REFUND',
      direction: 'CREDIT',
      isCredit: true,
      label: 'Refund',
      category: 'deposit',
      title: svcClean || 'Escrow Refund',
      subtitle: detRaw || 'Wallet Refund',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 5. BANK TRANSFER / WITHDRAWAL
  if (
    typeUp === 'WITHDRAWAL' ||
    typeLow === 'withdrawal' ||
    catLow === 'withdrawal'
  ) {
    return {
      kind: 'WITHDRAWAL',
      direction: 'DEBIT',
      isCredit: false,
      label: 'Withdrawal',
      category: 'withdrawal',
      title: titleClean || svcClean || 'Bank Withdrawal',
      subtitle: detRaw || 'Wallet Withdrawal',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  if (
    typeUp === 'BANK_TRANSFER' ||
    typeLow === 'bank_transfer' ||
    typeLow === 'bank transfer' ||
    catLow === 'bank_transfer' ||
    svcLow.includes('bank transfer')
  ) {
    return {
      kind: 'BANK_TRANSFER',
      direction: 'DEBIT',
      isCredit: false,
      label: 'Bank Transfer',
      category: 'bank_transfer',
      title: titleClean || svcClean || 'Bank Transfer',
      subtitle: detRaw || 'Interbank Transfer',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 6. SHOP WITHDRAW (seller shop -> main wallet)
  if (typeUp === 'SHOP_WITHDRAW_CREDIT' || typeLow === 'shop_withdraw_credit') {
    return {
      kind: 'DEPOSIT',
      direction: 'CREDIT',
      isCredit: true,
      label: 'Deposit',
      category: 'deposit',
      title: 'Shop Withdraw Credit',
      subtitle: detRaw || 'Credit from My Shop',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }
  if (typeUp === 'SHOP_WITHDRAW' || typeLow === 'shop_withdraw') {
    return {
      kind: 'TRANSFER_OUT',
      direction: 'DEBIT',
      isCredit: false,
      label: 'Transfer',
      category: 'transfer',
      title: 'Shop Wallet Withdraw',
      subtitle: detRaw || 'Withdrawn to Main Wallet',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: true,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: 'Main Wallet',
      note: '',
    };
  }

  // 7. REFERRAL BONUS
  if (typeUp === 'REFERRAL_BONUS' || typeLow === 'referral_bonus' || catLow === 'referral_bonus') {
    return {
      kind: 'REFERRAL_BONUS',
      direction: 'CREDIT',
      isCredit: true,
      label: 'Referral',
      category: 'referral_bonus',
      title: svcLow.includes('transfer') || refUp.startsWith('REFW')
        ? 'Referral Earnings Transfer'
        : 'Referral Bonus',
      subtitle: detRaw || 'Referral Reward',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 8. DEPOSIT (Paystack / Monnify / Wallet Funding)
  if (
    typeUp === 'DEPOSIT' ||
    typeLow === 'deposit' ||
    typeLow === 'wallet_funding' ||
    typeLow === 'credit' ||
    catLow === 'deposit' ||
    svcLow.includes('wallet deposit') ||
    svcLow.includes('wallet funding')
  ) {
    return {
      kind: 'DEPOSIT',
      direction: 'CREDIT',
      isCredit: true,
      label: 'Deposit',
      category: 'deposit',
      title: titleClean || svcClean || 'Wallet Deposit',
      subtitle: detRaw || 'Wallet Funded',
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 9. VTU (DATA / AIRTIME / CABLE / ELECTRICITY / WATER / EXAM)
  const receiptTypeLow = String(tx.receiptType || meta.receipt_type || '').trim().toLowerCase();
  const isVtuHint =
    receiptTypeLow === 'vtu' ||
    refUp.startsWith('NZ-VTU-') ||
    ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'exam_pin', 'water'].includes(catLow) ||
    ['data', 'airtime', 'cable', 'electricity', 'nepa', 'exam', 'exam_pin', 'water'].includes(typeLow);

  if (isVtuHint) {
    const vtuBlob = `${typeLow} ${catLow} ${svcLow} ${detLow}`;
    let kind: CanonicalTxKind = 'DATA';
    let label = 'Data';
    let category = 'data';
    if (typeLow === 'airtime' || catLow === 'airtime' || (vtuBlob.includes('airtime') && !/\b(mb|gb|tb)\b/.test(svcLow))) {
      kind = 'AIRTIME';
      label = 'Airtime';
      category = 'airtime';
    } else if (typeLow === 'cable' || catLow === 'cable' || /\b(dstv|gotv|startimes|cable)\b/.test(vtuBlob)) {
      kind = 'CABLE';
      label = 'Cable TV';
      category = 'cable';
    } else if (typeLow === 'electricity' || catLow === 'electricity' || /\b(electric|nepa|disco|ikeja|ekedc|aedc|kedco|ibedc|phedc|meter)\b/.test(vtuBlob)) {
      kind = 'ELECTRICITY';
      label = 'Electricity';
      category = 'electricity';
    } else if (typeLow === 'exam' || typeLow === 'exam_pin' || catLow === 'exam' || catLow === 'exam_pin' || /\b(waec|neco|nabteb|jamb|exam\s*pin)\b/.test(vtuBlob)) {
      kind = 'EXAM';
      label = 'Exam PIN';
      category = 'exam';
    } else if (typeLow === 'water' || catLow === 'water' || vtuBlob.includes('water bill')) {
      kind = 'WATER';
      label = 'Water';
      category = 'water';
    }
    const phone = String(tx.phone || meta.phone || '').trim();
    return {
      kind,
      direction: explicitDir || 'DEBIT',
      isCredit: explicitDir === 'CREDIT',
      label,
      category,
      title: svcClean || titleClean || `${label} Purchase`,
      subtitle: phone ? `${phone}${meta.plan_type ? ` • ${meta.plan_type}` : ''}` : detRaw,
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: false,
      isVtu: true,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 10. INVOICES
  if (
    catLow === 'invoices' ||
    typeUp === 'INVOICE' ||
    typeLow === 'invoice' ||
    typeLow === 'invoice_sale' ||
    typeLow === 'invoice_escrow_hold' ||
    (Boolean(tx.invoiceNumber) && !/^INV-ORD-/i.test(String(tx.invoiceNumber || '')))
  ) {
    const isCredit =
      explicitDir === 'CREDIT' ||
      tx.invoiceRole === 'seller' ||
      typeLow === 'invoice_sale' ||
      tx.isCredit === true;
    return {
      kind: 'INVOICE',
      direction: isCredit ? 'CREDIT' : 'DEBIT',
      isCredit,
      label: 'Invoice',
      category: 'invoices',
      title: titleClean || svcClean || 'Shop Invoice',
      subtitle: detRaw,
      isSwap: false,
      swapDirection: null,
      fromWallet: null,
      toWallet: null,
      isTransfer: false,
      isEasyBuy: false,
      isShopOrder: false,
      isInvoice: true,
      isVtu: false,
      senderName: '',
      receiverName: '',
      note: '',
    };
  }

  // 11. REAL SHOP ORDERS ONLY
  const isCredit =
    explicitDir === 'CREDIT' ||
    tx.orderRole === 'seller' ||
    tx.isCredit === true;
  return {
    kind: 'SHOP_ORDER',
    direction: isCredit ? 'CREDIT' : 'DEBIT',
    isCredit,
    label: 'Shop Order',
    category: 'market',
    title: titleClean || svcClean || 'Shop Order',
    subtitle: detRaw,
    isSwap: false,
    swapDirection: null,
    fromWallet: null,
    toWallet: null,
    isTransfer: false,
    isEasyBuy: false,
    isShopOrder: true,
    isInvoice: false,
    isVtu: false,
    senderName: '',
    receiverName: '',
    note: '',
  };
}

export function formatSignedNaira(amount: number, direction: TransactionDirection): string {
  const abs = Math.abs(Number(amount || 0));
  return `${direction === 'CREDIT' ? '+' : '-'}₦${abs.toLocaleString('en-NG')}`;
}
