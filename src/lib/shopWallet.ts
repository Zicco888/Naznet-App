import {
  pb,
  pbDb,
  runPbRequest,
  runAdminPbRequest,
  getAdminPocketBase,
  pbAdminUpdateRecord,
  pbPatchUserRecordResilient,
  pbFetchUserRecord,
  escapePbFilterValue,
  fetchUserCalculatedBalance,
  pbInsertTransactionResilient,
} from './pocketbaseClient';
import { fetchUserFreezeStatusFromSupabase } from './accountFreeze';
import {
  extractMissingOrderColumnName,
  fetchRawSellerOrderRowsFromSupabase,
  isMarketEscrowOrderRow,
  isSelfOrderRow,
  isValidUuid,
  safeAmount,
  safeQuantity,
} from './ordersEscrow';
import {
  deductStockForCompletedSale,
  releaseReservedStockForCancelledOrder,
  SaleStockLineItem,
} from './shopInventory';
import { updateUserBalance } from '../utils/userStorage';
import { qualifyReferralAfterSaleInSupabase } from './referralSettings';
import {
  formatClaimSplitConfirmation,
  normalizeDeliveryOption,
} from './deliverySettings';
import {
  calculateSellerFee,
  fetchTransactionChargeSettings,
  getCachedTransactionChargeSettings,
  resolveRecordBuyerFee,
  resolveRecordSellerFee,
} from './transactionCharges';
import { settleStaffCommissionForOrder } from './staffCommissions';

export interface ShopWalletRecord {
  id: string;
  shop: string;
  user: string;
  balance: number;
  status?: string;
  created?: string;
  updated?: string;
}

export interface WalletTransactionRow {
  id: string;
  shop?: string | null;
  shop_id?: string | null;
  user?: string | null;
  user_id?: string | null;
  order?: string | null;
  order_id?: string | null;
  type: 'credit' | 'debit' | 'escrow_claim' | 'withdraw' | 'escrow_hold' | 'refund' | string;
  amount: number;
  balance: number;
  status: string;
  balance_before: number;
  balance_after: number;
  description: string;
  created: string;
  created_at: string;
}

export interface ShopBalanceSnapshot {
  availableBalance: number;
  shopBalance: number;
  completedOrdersTotal: number;
  pendingEscrowTotal: number;
  withdrawnTotal: number;
  hasShopAvailableColumn: boolean;
  migrationSqlNeeded: boolean;
  walletTransactions: WalletTransactionRow[];
  withdrawals: Array<{
    id: string;
    amount: number;
    reference: string;
    service: string;
    details: string;
    status: string;
    created_at: string;
  }>;
}

export interface AtomicClaimResult {
  success: boolean;
  alreadyClaimed?: boolean;
  grossShopEarnings?: number;
  sellerFee?: number;
  buyerFee?: number;
  naznetEarnings?: number;
  amountCredited?: number;
  deliveryFeeToNaznet?: number;
  newAvailableBalance?: number;
  message: string;
  migrationSqlNeeded?: boolean;
}

export interface RepairClaimedOrdersResult {
  repairedCount: number;
  repairedAmount: number;
  repairedOrderIds: string[];
  message: string;
  migrationSqlNeeded?: boolean;
}

export interface AtomicShopWithdrawResult {
  success: boolean;
  error?: string;
  reference?: string;
  newShopBalance?: number;
  newWalletBalance?: number;
}

export interface FixMissingWithdrawalsResult {
  success: boolean;
  refundedCount: number;
  totalRefunded: number;
  refundedNames: string[];
  message: string;
}

const knownMissingShopCols = new Set<string>();
const knownMissingOrderWalletCols = new Set<string>();
const inFlightRepairByShop = new Map<string, Promise<RepairClaimedOrdersResult>>();
const pendingRepairToastByShop = new Map<string, string>();

export function consumePendingRepairToast(shopId?: string | null): string | null {
  if (!shopId) return null;
  const msg = pendingRepairToastByShop.get(shopId) || null;
  if (msg) pendingRepairToastByShop.delete(shopId);
  return msg;
}

function extractMissingCol(msg?: string | null): string | null {
  if (!msg) return null;
  const patterns = [
    /Could not find the '([^']+)' column/i,
    /column ["']?([a-zA-Z0-9_]+)["']? (?:of relation ["']?[a-zA-Z0-9_]+["']? )?does not exist/i,
    /[a-zA-Z0-9_]+\.([a-zA-Z0-9_]+) does not exist/i,
  ];
  for (const re of patterns) {
    const m = msg.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

function isPocketBaseNotFoundError(err: any): boolean {
  const status = Number(err?.status ?? err?.response?.code ?? 0);
  const msg = String(err?.message || err?.response?.message || '').toLowerCase();
  return (
    status === 404 ||
    msg.includes('missing or invalid collection') ||
    msg.includes('collection context') ||
    msg.includes('requested resource wasn\'t found') ||
    msg.includes('not found')
  );
}

function mapPocketBaseWalletTx(r: any): WalletTransactionRow {
  const createdVal = String(r?.created || r?.created_at || '');
  const balVal = safeAmount(r?.balance ?? r?.balance_after, 0);
  return {
    id: String(r?.id || ''),
    shop: r?.shop ?? r?.shop_id ?? null,
    shop_id: r?.shop ?? r?.shop_id ?? null,
    user: r?.user ?? r?.user_id ?? null,
    user_id: r?.user ?? r?.user_id ?? null,
    order: r?.order ?? r?.order_id ?? null,
    order_id: r?.order ?? r?.order_id ?? null,
    type: String(r?.type || ''),
    amount: safeAmount(r?.amount, 0),
    balance: balVal,
    status: String(r?.status || 'completed'),
    balance_before: safeAmount(r?.balance_before, 0),
    balance_after: balVal,
    description: String(r?.description || ''),
    created: createdVal,
    created_at: createdVal,
  };
}

function isCreditWalletTxType(type?: string | null): boolean {
  const t = String(type || '').trim().toLowerCase();
  return t === 'credit' || t === 'escrow_claim';
}

function isDebitWalletTxType(type?: string | null): boolean {
  const t = String(type || '').trim().toLowerCase();
  return t === 'debit' || t === 'withdraw';
}

/**
 * Fetch a shop's PocketBase `shop_wallets` record by `shop` relation ID.
 */
export async function pbGetShopWallet(shopId: string): Promise<ShopWalletRecord | null> {
  const cleanShopId = String(shopId || '').trim();
  if (!cleanShopId) return null;

  const esc = escapePbFilterValue(cleanShopId);
  try {
    const rec: any = await runPbRequest((client) =>
      client.collection('shop_wallets').getFirstListItem(`shop = "${esc}"`)
    );
    if (!rec) return null;
    return {
      id: String(rec.id),
      shop: String(rec.shop || rec.shop_id || cleanShopId),
      user: String(rec.user || rec.user_id || ''),
      balance: safeAmount(rec.balance, 0),
      status: rec.status ? String(rec.status) : 'active',
      created: rec.created ? String(rec.created) : undefined,
      updated: rec.updated ? String(rec.updated) : undefined,
    };
  } catch (err: any) {
    if (isPocketBaseNotFoundError(err)) return null;
    // Fallback if schema uses `shop_id` instead of `shop`
    try {
      const rec: any = await runPbRequest((client) =>
        client.collection('shop_wallets').getFirstListItem(`shop_id = "${esc}"`)
      );
      if (!rec) return null;
      return {
        id: String(rec.id),
        shop: String(rec.shop || rec.shop_id || cleanShopId),
        user: String(rec.user || rec.user_id || ''),
        balance: safeAmount(rec.balance, 0),
        status: rec.status ? String(rec.status) : 'active',
        created: rec.created ? String(rec.created) : undefined,
        updated: rec.updated ? String(rec.updated) : undefined,
      };
    } catch {
      return null;
    }
  }
}

/**
 * Create or update the shop's balance in PocketBase `shop_wallets` collection.
 */
export async function pbUpsertShopWalletBalance(params: {
  shopId: string;
  userId?: string | null;
  balance: number;
  status?: string;
}): Promise<{ record: ShopWalletRecord | null; error: any }> {
  const cleanShopId = String(params.shopId || '').trim();
  const cleanUserId = String(params.userId || '').trim();
  const safeBal = Math.max(0, safeAmount(params.balance, 0));

  if (!cleanShopId) {
    return { record: null, error: null };
  }

  try {
    const existing = await pbGetShopWallet(cleanShopId);
    if (existing?.id) {
      const updatePayload: Record<string, any> = {
        balance: safeBal,
      };
      if (cleanUserId && !existing.user) {
        updatePayload.user = cleanUserId;
      }
      if (params.status) {
        updatePayload.status = params.status;
      }

      try {
        const updated: any = await runPbRequest((client) =>
          client.collection('shop_wallets').update(existing.id, updatePayload)
        );
        return {
          record: {
            id: String(updated.id),
            shop: String(updated.shop || cleanShopId),
            user: String(updated.user || cleanUserId),
            balance: safeAmount(updated.balance, safeBal),
            status: updated.status ? String(updated.status) : 'active',
            created: updated.created ? String(updated.created) : undefined,
            updated: updated.updated ? String(updated.updated) : undefined,
          },
          error: null,
        };
      } catch {
        // Retry with minimal `{ balance }` payload in case optional fields differ
        const updated: any = await runPbRequest((client) =>
          client.collection('shop_wallets').update(existing.id, { balance: safeBal })
        );
        return {
          record: {
            id: String(updated.id),
            shop: String(updated.shop || cleanShopId),
            user: String(updated.user || cleanUserId),
            balance: safeAmount(updated.balance, safeBal),
            status: updated.status ? String(updated.status) : 'active',
          },
          error: null,
        };
      }
    }

    // Create new `shop_wallets` record
    const createPayloads: Array<Record<string, any>> = [
      {
        shop: cleanShopId,
        user: cleanUserId || undefined,
        balance: safeBal,
        status: params.status || 'active',
      },
      {
        shop: cleanShopId,
        user: cleanUserId || undefined,
        balance: safeBal,
      },
      {
        shop: cleanShopId,
        balance: safeBal,
      },
    ];

    let lastErr: any = null;
    for (const candidate of createPayloads) {
      const cleanBody: Record<string, any> = {};
      Object.entries(candidate).forEach(([k, v]) => {
        if (v !== undefined && v !== '') cleanBody[k] = v;
      });
      try {
        const created: any = await runPbRequest((client) =>
          client.collection('shop_wallets').create(cleanBody)
        );
        return {
          record: {
            id: String(created.id),
            shop: String(created.shop || cleanShopId),
            user: String(created.user || cleanUserId),
            balance: safeAmount(created.balance, safeBal),
            status: created.status ? String(created.status) : 'active',
            created: created.created ? String(created.created) : undefined,
          },
          error: null,
        };
      } catch (err: any) {
        lastErr = err;
        if (isPocketBaseNotFoundError(err)) {
          return { record: null, error: null };
        }
      }
    }

    return { record: null, error: lastErr };
  } catch (err: any) {
    if (isPocketBaseNotFoundError(err)) {
      return { record: null, error: null };
    }
    return { record: null, error: err };
  }
}

/**
 * Fetch all PocketBase `wallet_transactions` records for a shop.
 */
export async function pbFetchWalletTransactions(shopId: string): Promise<WalletTransactionRow[]> {
  const cleanShopId = String(shopId || '').trim();
  if (!cleanShopId) return [];

  const esc = escapePbFilterValue(cleanShopId);
  try {
    const rows: any[] = await runPbRequest((client) =>
      client.collection('wallet_transactions').getFullList({
        filter: `shop = "${esc}"`,
        sort: '-created',
      })
    );
    return Array.isArray(rows) ? rows.map(mapPocketBaseWalletTx) : [];
  } catch (err: any) {
    if (isPocketBaseNotFoundError(err)) return [];
    // Fallback filter by `shop_id` if older collection schema used `shop_id`
    try {
      const rows: any[] = await runPbRequest((client) =>
        client.collection('wallet_transactions').getFullList({
          filter: `shop_id = "${esc}"`,
          sort: '-created',
        })
      );
      return Array.isArray(rows) ? rows.map(mapPocketBaseWalletTx) : [];
    } catch {
      return [];
    }
  }
}

/**
 * Create a PocketBase `wallet_transactions` record using the canonical fields:
 * `shop`, `user`, `balance`, `type` ('credit' | 'debit'), `amount`, `status`, `order`, `created`.
 */
export async function insertWalletTransactionAtomic(params: {
  shopId: string;
  userId?: string | null;
  orderId?: string | null;
  type: 'credit' | 'debit' | 'escrow_claim' | 'withdraw' | 'escrow_hold' | 'refund' | 'invoice_escrow_hold';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  description: string;
  status?: string;
}): Promise<{ id: string | null; error: any; tableMissing: boolean; usedFallbackTx?: boolean }> {
  const { shopId, userId, orderId, type, amount, balanceAfter, description } = params;
  const cleanShopId = String(shopId || '').trim();
  const cleanUserId = String(userId || '').trim();
  const cleanOrderId = String(orderId || '').trim();
  const safeAmt = safeAmount(amount, 0);
  const safeBalAfter = safeAmount(balanceAfter, 0);
  const txStatus = params.status || 'completed';

  // Normalize to PocketBase `credit` / `debit` types
  const normalizedType: 'credit' | 'debit' =
    type === 'debit' || type === 'withdraw' || type === 'refund' ? 'debit' : 'credit';

  // Only pass `order` when it looks like a PocketBase record ID (avoids relation validation failure on non-ID strings like WDR-...)
  const isLikelyPbOrderId = Boolean(
    cleanOrderId &&
      !cleanOrderId.startsWith('WDR-') &&
      !cleanOrderId.startsWith('INV-') &&
      cleanOrderId.length >= 10
  );

  const candidatePayloads: Array<Record<string, any>> = [
    {
      shop: cleanShopId,
      user: cleanUserId || undefined,
      balance: safeBalAfter,
      type: normalizedType,
      amount: safeAmt,
      status: txStatus,
      order: isLikelyPbOrderId ? cleanOrderId : undefined,
      description,
    },
    {
      shop: cleanShopId,
      user: cleanUserId || undefined,
      balance: safeBalAfter,
      type: normalizedType,
      amount: safeAmt,
      status: txStatus,
      order: isLikelyPbOrderId ? cleanOrderId : undefined,
    },
    {
      shop: cleanShopId,
      user: cleanUserId || undefined,
      balance: safeBalAfter,
      type: normalizedType,
      amount: safeAmt,
      status: txStatus,
    },
    {
      shop: cleanShopId,
      balance: safeBalAfter,
      type: normalizedType,
      amount: safeAmt,
      status: txStatus,
    },
  ];

  let lastErr: any = null;
  for (const rawPayload of candidatePayloads) {
    const cleanPayload: Record<string, any> = {};
    Object.entries(rawPayload).forEach(([k, v]) => {
      if (v !== undefined && v !== '') cleanPayload[k] = v;
    });

    try {
      const created: any = await runPbRequest((client) =>
        client.collection('wallet_transactions').create(cleanPayload)
      );
      return {
        id: created?.id ? String(created.id) : null,
        error: null,
        tableMissing: false,
      };
    } catch (err: any) {
      lastErr = err;
      if (isPocketBaseNotFoundError(err)) {
        break;
      }
      // If 400 validation error, continue to next more minimal payload
      const status = Number(err?.status ?? err?.response?.code ?? 0);
      if (status !== 400) {
        return { id: null, error: err, tableMissing: false };
      }
    }
  }

  // Fallback audit entry in PocketBase `transactions` if `wallet_transactions` collection is not yet provisioned
  if (cleanUserId && isValidUuid(cleanUserId)) {
    const fallbackRef =
      normalizedType === 'credit' && cleanOrderId
        ? `ESCROW-CLAIM-${cleanOrderId}`
        : normalizedType === 'debit'
        ? `SHOP-WALLET-WDR-${Date.now()}`
        : `WALLET-TX-${normalizedType.toUpperCase()}-${cleanOrderId || Date.now()}`;

    const txRes = await pbInsertTransactionResilient({
      preferAdmin: false,
      fallbackType: normalizedType === 'credit' ? 'escrow_claim' : 'withdraw',
      payload: {
        user_id: cleanUserId,
        type: normalizedType === 'credit' ? 'ESCROW_CLAIM' : 'SHOP_WALLET_WITHDRAW',
        service: 'Shop Escrow Wallet',
        details: description,
        amount: safeAmt,
        status: txStatus,
        reference: fallbackRef,
        created_at: new Date().toISOString(),
      },
    });

    return {
      id: txRes.record?.id ? String(txRes.record.id) : null,
      error: txRes.error || null,
      tableMissing: false,
      usedFallbackTx: true,
    };
  }

  return { id: null, error: lastErr, tableMissing: false };
}

export function isClaimedOrDeliveredStatus(
  status?: string | null,
  escrowStatus?: string | null,
  escrowClaimed?: boolean | null
): boolean {
  if (escrowClaimed === true) return true;
  const s = String(status || '').trim().toLowerCase();
  const e = String(escrowStatus || '').trim().toLowerCase();
  return (
    s === 'claimed' ||
    s === 'delivered' ||
    s === 'completed' ||
    e === 'completed' ||
    e === 'released' ||
    e === 'released_by_admin' ||
    e.startsWith('released')
  );
}

export function isCancelledOrderStatus(
  status?: string | null,
  escrowStatus?: string | null
): boolean {
  const s = String(status || '').trim().toLowerCase();
  const e = String(escrowStatus || '').trim().toLowerCase();
  return (
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'cancelled_by_seller' ||
    s === 'cancelled_by_buyer' ||
    s === 'cancelled_by_admin' ||
    s.startsWith('cancelled') ||
    s.startsWith('canceled') ||
    s === 'refunded' ||
    s.startsWith('refunded') ||
    e === 'refunded' ||
    e === 'refunded_by_admin' ||
    e.startsWith('refunded') ||
    e === 'cancelled' ||
    e.startsWith('cancelled') ||
    e.startsWith('canceled')
  );
}

export function isPendingOrderStatus(
  status?: string | null,
  escrowStatus?: string | null,
  escrowClaimed?: boolean | null
): boolean {
  if (isClaimedOrDeliveredStatus(status, escrowStatus, escrowClaimed)) return false;
  if (isCancelledOrderStatus(status, escrowStatus)) return false;
  return true;
}

/**
 * Resolve the Naznet Delivery Fee (goes to Naznet Admin Wallet, NEVER to Shop).
 * Option 2 (Pickup) and Option 3 (Shop's Rider) always return 0.
 */
export function resolveOrderDeliveryFee(order: any): number {
  if (!order || typeof order !== 'object') return 0;
  const firstIt = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
  const rawFee = safeAmount(
    order.deliveryFee ??
      order.delivery_fee ??
      firstIt?.deliveryFee ??
      firstIt?.delivery_fee ??
      firstIt?.transport?.delivery_fee ??
      order.transport_meta?.delivery_fee,
    0
  );
  const rawOption =
    order.deliveryOption ??
    order.delivery_option ??
    order.delivery_type ??
    firstIt?.deliveryOption ??
    firstIt?.delivery_option ??
    firstIt?.transport?.delivery_option ??
    order.transport_meta?.delivery_option;
  const normalizedOpt = normalizeDeliveryOption(rawOption, rawFee);
  return normalizedOpt === 'naznet_delivery' ? rawFee : 0;
}

/**
 * Resolve total amount paid by customer (Items Subtotal + Naznet Delivery Fee).
 */
export function resolveOrderTotalPaid(order: any): number {
  if (!order || typeof order !== 'object') return 0;
  const direct = safeAmount(
    order.totalPaid ?? order.total_paid ?? order.total_amount ?? order.total ?? order.grand_total,
    0
  );
  if (direct > 0) return direct;

  const itemsSum = Array.isArray(order.items)
    ? order.items.reduce((sum: number, it: any) => {
        const q = safeQuantity(it?.quantity ?? it?.qty, 1);
        const p = safeAmount(it?.price ?? it?.unit_price ?? it?.rate, 0);
        const lineAmt = safeAmount(it?.amount ?? it?.total, 0);
        return sum + (p > 0 ? p * q : lineAmt);
      }, 0)
    : 0;
  const deliveryFee = resolveOrderDeliveryFee(order);
  const buyerFee = resolveRecordBuyerFee(order);
  if (itemsSum > 0) return itemsSum + deliveryFee + buyerFee;

  const unit = safeAmount(order.unit_price ?? order.price, 0);
  const qty = safeQuantity(order.quantity, 1);
  return (unit > 0 ? unit * qty : 0) + deliveryFee + buyerFee;
}

/**
 * Resolve the SHOP'S GROSS Product Subtotal (Items ONLY — NEVER includes Naznet Delivery Fee or Buyer Fee).
 * Used to determine the Seller Fee Tier on Claim Funds and Pending Escrow display.
 */
export function resolveOrderGrossShopEarnings(order: any): number {
  if (!order || typeof order !== 'object') return 0;
  const firstIt = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
  const deliveryFee = resolveOrderDeliveryFee(order);
  const buyerFee = resolveRecordBuyerFee(order);
  const nonShopFees = deliveryFee + buyerFee;
  const totalPaid = resolveOrderTotalPaid(order);

  // 1. Explicit split fields saved on order or items[0]
  const explicitShopEarnings = safeAmount(
    order.shop_earnings ??
      order.items_subtotal ??
      firstIt?.shop_earnings ??
      firstIt?.items_subtotal ??
      firstIt?.transport?.product_subtotal ??
      order.subtotal,
    0
  );
  if (explicitShopEarnings > 0) {
    if (nonShopFees > 0 && totalPaid > nonShopFees && explicitShopEarnings >= totalPaid) {
      return Math.max(0, totalPaid - nonShopFees);
    }
    return explicitShopEarnings;
  }

  // 2. Explicit split escrow_amount strictly less than totalPaid
  const rawEscrow = safeAmount(order.escrow_amount, 0);
  if (rawEscrow > 0 && nonShopFees > 0 && totalPaid > nonShopFees && rawEscrow <= totalPaid - nonShopFees) {
    return rawEscrow;
  }

  // 3. Subtract Naznet Delivery Fee and Buyer Fee from totalPaid
  if (totalPaid > 0) {
    return Math.max(0, totalPaid - nonShopFees);
  }

  // 4. Fallback to summing line items
  if (Array.isArray(order.items) && order.items.length > 0) {
    const itemsSum = order.items.reduce((sum: number, it: any) => {
      const q = safeQuantity(it?.quantity ?? it?.qty, 1);
      const p = safeAmount(it?.price ?? it?.unit_price ?? it?.rate, 0);
      const lineAmt = safeAmount(it?.amount ?? it?.total, 0);
      return sum + (p > 0 ? p * q : lineAmt);
    }, 0);
    if (itemsSum > 0) return itemsSum;
  }

  const unit = safeAmount(order.unit_price ?? order.price, 0);
  const qty = safeQuantity(order.quantity, 1);
  return unit > 0 ? unit * qty : 0;
}

/**
 * Resolve the SHOP'S claimable / released escrow amount.
 * - For already-claimed orders: returns net amount credited after Seller Charge deduction (`escrow_released_amount`).
 * - For pending orders: returns Gross Product Subtotal (Seller Charge is NOT deducted until Seller claims).
 */
export function resolveOrderEscrowAmount(order: any): number {
  if (!order || typeof order !== 'object') return 0;
  const deliveryFee = resolveOrderDeliveryFee(order);
  const buyerFee = resolveRecordBuyerFee(order);
  const nonShopFees = deliveryFee + buyerFee;
  const totalPaid = resolveOrderTotalPaid(order);
  const gross = resolveOrderGrossShopEarnings(order);

  // 1. If already released and recorded explicitly (net of seller fee)
  const releasedAmt = safeAmount(order.escrow_released_amount, 0);
  if (releasedAmt > 0) {
    if (nonShopFees > 0 && totalPaid > nonShopFees && releasedAmt >= totalPaid) {
      return Math.max(0, totalPaid - nonShopFees);
    }
    return releasedAmt;
  }

  // 2. If marked claimed and sellerFee was stored without escrow_released_amount
  const isClaimed =
    order.escrow_claimed === true ||
    order.is_claimed === true ||
    ['claimed', 'completed', 'delivered'].includes(String(order.status || '').toLowerCase());
  const storedSellerFee = resolveRecordSellerFee(order);
  if (isClaimed && storedSellerFee > 0 && gross > storedSellerFee) {
    return Math.max(0, gross - storedSellerFee);
  }

  return gross;
}

export function readShopAvailableFromRow(shopRow: any): number {
  if (!shopRow || typeof shopRow !== 'object') return 0;
  if (shopRow.available_balance !== undefined && shopRow.available_balance !== null) {
    return safeAmount(shopRow.available_balance, 0);
  }
  if (shopRow.shop_balance !== undefined && shopRow.shop_balance !== null) {
    return safeAmount(shopRow.shop_balance, 0);
  }
  if (shopRow.shop_available_balance !== undefined && shopRow.shop_available_balance !== null) {
    return safeAmount(shopRow.shop_available_balance, 0);
  }
  return safeAmount(shopRow.balance, 0);
}

export async function updateShopRowSchemaAdaptive(
  shopId: string,
  rawUpdates: Record<string, any>
): Promise<{ data: any; error: any; missingColumns: string[] }> {
  const payload = { ...rawUpdates };
  const missingColumns: string[] = [];

  for (const col of knownMissingShopCols) {
    if (Object.prototype.hasOwnProperty.call(payload, col)) {
      missingColumns.push(col);
      delete payload[col];
    }
  }

  for (let attempt = 0; attempt < 12; attempt++) {
    if (Object.keys(payload).length === 0) {
      return { data: null, error: null, missingColumns };
    }
    const { data, error } = await pbDb
      .from('shops')
      .update(payload as any)
      .eq('id', shopId)
      .select('*')
      .maybeSingle();

    if (!error) {
      return { data, error: null, missingColumns };
    }

    const missingCol = extractMissingCol(error.message);
    if (missingCol && Object.prototype.hasOwnProperty.call(payload, missingCol)) {
      knownMissingShopCols.add(missingCol);
      if (!missingColumns.includes(missingCol)) missingColumns.push(missingCol);
      delete payload[missingCol];
      continue;
    }

    return { data: null, error, missingColumns };
  }

  return {
    data: null,
    error: { message: 'Shop wallet update exceeded schema adaptation attempts' },
    missingColumns,
  };
}

async function updateOrderClaimSchemaAdaptive(
  orderId: string,
  rawUpdates: Record<string, any>
): Promise<{ data: any; error: any; missingColumns: string[] }> {
  const payload = { ...rawUpdates };
  const missingColumns: string[] = [];

  for (const col of knownMissingOrderWalletCols) {
    if (Object.prototype.hasOwnProperty.call(payload, col)) {
      missingColumns.push(col);
      delete payload[col];
    }
  }

  for (let attempt = 0; attempt < 12; attempt++) {
    const { data, error } = await pbDb
      .from('orders')
      .update(payload as any)
      .eq('id', orderId)
      .select('*')
      .maybeSingle();

    if (!error && data) {
      return { data, error: null, missingColumns };
    }

    if (!error && !data) {
      return { data: { id: orderId, ...payload }, error: null, missingColumns };
    }

    const errMsg = String(error?.message || '');
    if (payload.status === 'COMPLETED' && /\bstatus\b/i.test(errMsg)) {
      payload.status = 'completed';
      continue;
    }
    if (
      typeof payload.status === 'string' &&
      payload.status.toUpperCase().startsWith('CANCELLED') &&
      payload.status !== 'cancelled' &&
      /\bstatus\b/i.test(errMsg)
    ) {
      payload.status = 'cancelled';
      continue;
    }
    if (
      typeof payload.escrow_status === 'string' &&
      payload.escrow_status.toUpperCase() === 'RELEASED_BY_ADMIN' &&
      /\bescrow_status\b/i.test(errMsg)
    ) {
      payload.escrow_status = 'released';
      continue;
    }
    if (
      typeof payload.escrow_status === 'string' &&
      payload.escrow_status.toUpperCase() === 'REFUNDED_BY_ADMIN' &&
      /\bescrow_status\b/i.test(errMsg)
    ) {
      payload.escrow_status = 'refunded';
      continue;
    }

    const missingCol = extractMissingOrderColumnName(errMsg) || extractMissingCol(errMsg);
    if (missingCol) {
      knownMissingOrderWalletCols.add(missingCol);
      if (!missingColumns.includes(missingCol)) missingColumns.push(missingCol);
      if (Object.prototype.hasOwnProperty.call(payload, missingCol)) {
        delete payload[missingCol];
      }
      continue;
    }

    return { data: null, error, missingColumns };
  }

  return {
    data: null,
    error: { message: 'Order claim update exceeded schema adaptation attempts' },
    missingColumns,
  };
}

function doesOrderBelongToShop(order: any, shopId: string, ownerId: string, shopName: string): boolean {
  if (order.shop_id && shopId && String(order.shop_id) === String(shopId)) return true;
  if (order.seller_id && ownerId && String(order.seller_id) === String(ownerId)) return true;
  if (order.merchant_id && ownerId && String(order.merchant_id) === String(ownerId)) return true;
  if (
    order.store_name &&
    shopName &&
    String(order.store_name).trim().toLowerCase() === String(shopName).trim().toLowerCase()
  ) {
    return true;
  }
  if (Array.isArray(order.items)) {
    return order.items.some(
      (it: any) =>
        (shopId && it?.shop_id === shopId) ||
        (ownerId && it?.seller_id === ownerId) ||
        (shopName &&
          it?.shop_name &&
          String(it.shop_name).trim().toLowerCase() === String(shopName).trim().toLowerCase())
    );
  }
  return false;
}

/**
 * Purge legacy localStorage shop/wallet keys so devices never diverge.
 */
export function purgeLegacyShopLocalStorage(shopId?: string, ownerId?: string) {
  if (typeof localStorage === 'undefined') return;
  try {
    if (shopId) {
      localStorage.removeItem(`naznet_shop_withdrawals_${shopId}`);
      localStorage.removeItem(`naznet_shop_orders_${shopId}`);
    }
    if (ownerId) {
      localStorage.removeItem(`naznet_user_shop_${ownerId}`);
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * When a buyer places a new Escrow order, hold the pending escrow on the shop row in PocketBase.
 */
export async function holdEscrowFundsForNewOrder(params: {
  shopId?: string | null;
  ownerId?: string | null;
  orderId: string;
  amount: number;
  productName?: string;
}): Promise<void> {
  const { shopId, ownerId, orderId, amount, productName } = params;
  const safeAmt = safeAmount(amount, 0);
  if (!shopId || !isValidUuid(shopId) || safeAmt <= 0) return;

  try {
    const { data: shopRow } = await pbDb
      .from('shops')
      .select('*')
      .eq('id', shopId)
      .maybeSingle();

    if (!shopRow) return;

    const prevPending = safeAmount(shopRow.pending_escrow ?? shopRow.pending_balance, 0);
    const walletRec = await pbGetShopWallet(shopId);
    const prevAvail = walletRec ? walletRec.balance : readShopAvailableFromRow(shopRow);

    await updateShopRowSchemaAdaptive(shopId, {
      pending_escrow: prevPending + safeAmt,
      pending_balance: prevPending + safeAmt,
    });

    await insertWalletTransactionAtomic({
      shopId,
      userId: ownerId || shopRow.owner_id,
      orderId,
      type: 'credit',
      amount: safeAmt,
      balanceBefore: prevAvail,
      balanceAfter: prevAvail,
      status: 'pending',
      description: `Escrow locked for Order #${String(orderId).slice(0, 8)} - ${productName || shopRow.name || 'Product'}`,
    });
  } catch (err) {
    console.warn('Non-blocking escrow_hold sync note:', err);
  }
}

async function syncLinkedInvoiceAfterOrderClaim(params: {
  orderRow: any;
  releaseAmount: number;
  nowIso: string;
  escrowCode?: string | null;
  shopName?: string | null;
  sellerFee?: number;
  buyerFee?: number;
  naznetEarnings?: number;
  isAdminRelease?: boolean;
}): Promise<void> {
  const {
    orderRow,
    releaseAmount,
    nowIso,
    escrowCode,
    shopName,
    sellerFee,
    buyerFee,
    naznetEarnings,
    isAdminRelease,
  } = params;
  try {
    const firstItem =
      Array.isArray(orderRow?.items) && orderRow.items.length > 0 ? orderRow.items[0] : null;
    const rawInvNum =
      orderRow?.invoice_number ||
      orderRow?.order_number ||
      firstItem?.invoice_number ||
      null;
    const invNum = rawInvNum ? String(rawInvNum).trim() : '';
    const ordId = orderRow?.id ? String(orderRow.id) : '';
    const buyerUid = String(
      orderRow?.buyer_id || orderRow?.user_id || orderRow?.customer_id || firstItem?.buyer_id || ''
    ).trim();

    if (invNum) {
      const { data: invRow } = await pbDb
        .from('invoices')
        .select('*')
        .eq('invoice_number', invNum)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (invRow && invRow.id) {
        const isAlreadyReleased =
          invRow.escrow_claimed === true &&
          String(invRow.escrow_status || '').toLowerCase().startsWith('released') &&
          String(invRow.status || '').toLowerCase() === 'completed';

        if (!isAlreadyReleased) {
          const payload: Record<string, any> = {
            status: 'completed',
            escrow_status: isAdminRelease ? 'RELEASED_BY_ADMIN' : 'released',
            escrow_claimed: true,
            escrow_claimed_at: nowIso,
            amount_paid: safeAmount(invRow.grand_total, releaseAmount),
            balance_due: 0,
          };
          if (sellerFee !== undefined) {
            payload.sellerFee = sellerFee;
            payload.seller_fee = sellerFee;
          }
          if (buyerFee !== undefined) {
            payload.buyerFee = buyerFee;
            payload.buyer_fee = buyerFee;
          }
          if (naznetEarnings !== undefined) {
            payload.naznetEarnings = naznetEarnings;
            payload.naznet_earnings = naznetEarnings;
          }
          if (escrowCode) {
            payload.escrow_code = escrowCode;
          }
          for (let attempt = 0; attempt < 16; attempt++) {
            const { error: invErr } = await pbDb
              .from('invoices')
              .update(payload)
              .eq('id', invRow.id);
            if (!invErr) break;
            if (
              payload.escrow_status === 'RELEASED_BY_ADMIN' &&
              /\bescrow_status\b/i.test(String(invErr.message || ''))
            ) {
              payload.escrow_status = 'released';
              continue;
            }
            const missingCol = invErr.message?.match(/Could not find the '([^']+)' column/i)?.[1];
            if (missingCol && Object.prototype.hasOwnProperty.call(payload, missingCol)) {
              delete payload[missingCol];
              continue;
            }
            console.error('INVOICE SYNC AFTER ORDER CLAIM FAILED:', invErr);
            break;
          }
        }

        // Update any pending PocketBase wallet_transactions linked to this order to completed
        if (ordId) {
          try {
            const escOrd = escapePbFilterValue(ordId);
            const pendingRows: any[] = await runPbRequest((client) =>
              client.collection('wallet_transactions').getFullList({
                filter: `order = "${escOrd}" && status = "pending"`,
              })
            );
            for (const row of pendingRows || []) {
              await runPbRequest((client) =>
                client.collection('wallet_transactions').update(row.id, { status: 'completed' })
              ).catch(() => {});
            }
          } catch {
            // non-blocking
          }
        }

        // Save Buyer Trade Completed notification for this invoice
        try {
          const raw = localStorage.getItem('naznet_trade_notifications_v1');
          const existing = raw ? JSON.parse(raw) : [];
          const notifId = `trade-complete-${invNum}`;
          const nextNotif = {
            id: notifId,
            userId: invRow.buyer_id || orderRow?.buyer_id || null,
            title: 'Trade Completed ✓',
            message: `Your ₦${Number(releaseAmount || invRow.grand_total || 0).toLocaleString('en-NG')} for Invoice ${invNum} has been released to ${shopName || orderRow?.store_name || 'Seller'}. Goods received — tap to view Completed Receipt.`,
            time: new Date(nowIso).toLocaleTimeString('en-NG', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            read: false,
            invoiceNumber: invNum,
            invoiceId: invRow.id,
          };
          const filtered = (Array.isArray(existing) ? existing : []).filter(
            (n: any) => n?.id !== notifId
          );
          localStorage.setItem('naznet_trade_notifications_v1', JSON.stringify([nextNotif, ...filtered].slice(0, 30)));
        } catch {
          // ignore storage errors
        }
      }
    }

    // Update Buyer's original "Escrow Held" transaction(s) -> "Completed - Delivered"
    const ordRefShort = ordId ? `ORD-${ordId.slice(0, 8)}` : '';
    const ordRefUpper = ordId ? `ORD-${ordId.slice(0, 8).toUpperCase()}` : '';
    const rawOrderNum = String(orderRow?.order_number || firstItem?.reference || '').trim();
    const candidateRefs = Array.from(
      new Set(
        [
          invNum,
          invNum ? `${invNum}-SELLER` : '',
          rawOrderNum,
          ordRefShort,
          ordRefUpper,
          ordId,
        ].filter(Boolean)
      )
    );

    if (candidateRefs.length > 0) {
      const currentAuthId = pb.authStore.record?.id ? String(pb.authStore.record.id) : '';
      const isCrossUser = Boolean(
        isAdminRelease || (buyerUid && (!currentAuthId || currentAuthId !== buyerUid))
      );
      const adminClient = isCrossUser ? await getAdminPocketBase() : null;

      if (isCrossUser && adminClient) {
        try {
          const refFilter = candidateRefs
            .map((r) => `reference="${escapePbFilterValue(r)}"`)
            .join(' || ');
          const filterExpr = buyerUid
            ? `user_id="${escapePbFilterValue(buyerUid)}" && (${refFilter})`
            : refFilter;
          const txList = await runAdminPbRequest(adminClient, (c) =>
            c.collection('transactions').getList(1, 20, { filter: filterExpr })
          );
          for (const txRow of txList?.items || []) {
            const refUpper = String(txRow?.reference || '').toUpperCase();
            if (refUpper.startsWith('REFUND-') || refUpper.startsWith('RELEASE-ADMIN-')) continue;
            await pbAdminUpdateRecord('transactions', String(txRow.id), {
              status: 'Completed - Delivered',
            }).catch(async () => {
              await pbAdminUpdateRecord('transactions', String(txRow.id), {
                status: 'completed',
              }).catch(() => {});
            });
          }
        } catch {
          // non-blocking
        }
      } else {
        const { error: txUpdErr } = await pbDb
          .from('transactions')
          .update({ status: 'Completed - Delivered' })
          .in('reference', candidateRefs);
        if (txUpdErr) {
          await pbDb
            .from('transactions')
            .update({ status: 'completed' })
            .in('reference', candidateRefs);
        }
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
      if (invNum) {
        const { data: freshInv } = await pbDb
          .from('invoices')
          .select('*')
          .eq('invoice_number', invNum)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (freshInv) {
          window.dispatchEvent(new CustomEvent('naznet_invoice_updated', { detail: freshInv }));
        }
      }
    }
  } catch (err) {
    console.warn('syncLinkedInvoiceAfterOrderClaim note:', err);
  }
}

/**
 * 100% POCKETBASE ESCROW CLAIM FLOW:
 * 1. Fetch order from PocketBase `orders` by `id`.
 * 2. Check not already claimed.
 * 3. Verify entered `escrow_code`.
 * 4. Mark order completed/claimed in PocketBase `orders`.
 * 5. Update `shop_wallets` balance in PocketBase (and sync `shops` balance).
 * 6. Create a `credit` record in PocketBase `wallet_transactions`.
 */
const inFlightClaimOrderIds = new Set<string>();

export async function claimEscrowOrderAtomic(params: {
  orderId: string;
  secretKeyInput: string;
  shopId: string;
  ownerId?: string | null;
  enteredBy?: string | null;
  bypassSecretCheck?: boolean;
}): Promise<AtomicClaimResult> {
  const { orderId, secretKeyInput, shopId, ownerId, enteredBy, bypassSecretCheck } = params;
  const isAdminRelease = Boolean(bypassSecretCheck);

  if (!orderId) {
    return { success: false, message: 'Invalid order reference.' };
  }

  // Prevent rapid double-click / concurrent release race conditions
  if (inFlightClaimOrderIds.has(orderId)) {
    return {
      success: false,
      alreadyClaimed: true,
      message: 'Already processed',
    };
  }

  inFlightClaimOrderIds.add(orderId);
  try {
    // 1. Fetch authoritative order row from PocketBase
    const { data: freshOrder, error: fetchOrderErr } = await pbDb
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchOrderErr || !freshOrder) {
      return {
        success: false,
        message: fetchOrderErr?.message || 'Order not found in database.',
      };
    }

    if (!isAdminRelease && isSelfOrderRow(freshOrder, ownerId)) {
      return {
        success: false,
        message: 'Self Order - Cannot Claim. You cannot claim escrow funds on your own order.',
      };
    }

    // 2. Check already claimed / completed / cancelled / refunded BEFORE computing or crediting
    if (
      isClaimedOrDeliveredStatus(
        freshOrder.status,
        freshOrder.escrow_status,
        freshOrder.escrow_claimed === true || freshOrder.is_claimed === true
      )
    ) {
      return {
        success: false,
        alreadyClaimed: true,
        message: isAdminRelease ? 'Already processed' : 'This order was already claimed',
      };
    }

    if (
      isCancelledOrderStatus(freshOrder.status, freshOrder.escrow_status) ||
      freshOrder.refundProcessed === true ||
      freshOrder.refund_processed === true
    ) {
      return {
        success: false,
        message: isAdminRelease
          ? 'Already processed'
          : 'This order was cancelled and cannot be claimed.',
      };
    }

    // Shop ONLY receives Product Subtotal (NEVER Naznet Delivery Fee, NEVER Buyer Fee)
    // Seller Fee is deducted ONLY RIGHT NOW on Claim/Release based on Product Subtotal tier!
    const deliveryFeeToNaznet = resolveOrderDeliveryFee(freshOrder);
    const buyerFee = resolveRecordBuyerFee(freshOrder);
    const grossShopEarnings = resolveOrderGrossShopEarnings(freshOrder);
    const { settings: liveChargeSettings } = await fetchTransactionChargeSettings().catch(() => ({
      settings: getCachedTransactionChargeSettings(),
    }));
    const sellerChargeCalc = calculateSellerFee(grossShopEarnings, liveChargeSettings);
    const sellerFee = sellerChargeCalc.sellerFee;
    const amount = sellerChargeCalc.netSellerReceives;
    const naznetEarnings = sellerFee + buyerFee;

    // 3. Verify Escrow Code matches (skipped when Admin triggers Force Release)
    if (!isAdminRelease) {
      const cleanInput = String(secretKeyInput || '').trim().toUpperCase();
      let expectedKey = String(
        freshOrder.escrow_code ||
          freshOrder.escrow_secret_key ||
          freshOrder.secret_key ||
          (Array.isArray(freshOrder.items) ? freshOrder.items[0]?.secret_key : '') ||
          ''
      )
        .trim()
        .toUpperCase();

      if (!expectedKey && (freshOrder.invoice_number || freshOrder.order_number)) {
        try {
          const lookupInv = String(freshOrder.invoice_number || freshOrder.order_number || '').trim();
          const { data: invRow } = await pbDb
            .from('invoices')
            .select('escrow_code')
            .eq('invoice_number', lookupInv)
            .maybeSingle();
          if (invRow?.escrow_code) {
            expectedKey = String(invRow.escrow_code).trim().toUpperCase();
          }
        } catch {
          // ignore fallback lookup errors
        }
      }

      if (!cleanInput || !expectedKey || cleanInput !== expectedKey) {
        return {
          success: false,
          message: 'Wrong escrow code, ask buyer for correct code',
        };
      }
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, message: 'Amount is 0 - cannot claim' };
    }

    // Resolve Seller's Shop ID cleanly (including owner_id and store_name fallbacks for Admin Override)
    let targetShopId: string | null =
      (isValidUuid(shopId) ? shopId : null) ||
      (isValidUuid(freshOrder.shop_id) ? freshOrder.shop_id : null) ||
      (isValidUuid(freshOrder.vendor_id) ? freshOrder.vendor_id : null);

    let freshShop: any = null;
    if (targetShopId) {
      const { data } = await pbDb.from('shops').select('*').eq('id', targetShopId).maybeSingle();
      if (data) freshShop = data;
    }

    if (!freshShop) {
      const candidateOwner = String(
        ownerId || freshOrder.seller_id || freshOrder.merchant_id || ''
      ).trim();
      if (candidateOwner && isValidUuid(candidateOwner)) {
        const { data } = await pbDb
          .from('shops')
          .select('*')
          .eq('owner_id', candidateOwner)
          .limit(1)
          .maybeSingle();
        if (data?.id) {
          freshShop = data;
          targetShopId = String(data.id);
        }
      }
    }

    if (!freshShop) {
      const storeNameCandidate = String(
        freshOrder.store_name ||
          (Array.isArray(freshOrder.items) ? freshOrder.items[0]?.shop_name : '') ||
          ''
      ).trim();
      if (storeNameCandidate) {
        const { data: allShops } = await pbDb.from('shops').select('*').limit(200);
        const matched = (allShops || []).find(
          (s: any) => String(s?.name || '').trim().toLowerCase() === storeNameCandidate.toLowerCase()
        );
        if (matched?.id) {
          freshShop = matched;
          targetShopId = String(matched.id);
        }
      }
    }

    if (!targetShopId || !freshShop) {
      return {
        success: false,
        message: 'Shop account not found for this order.',
      };
    }

    const existingWallet = await pbGetShopWallet(targetShopId);

    const nowIso = new Date().toISOString();
    const resolvedOwnerId = String(ownerId || freshShop.owner_id || '').trim();
    const rawOrderNum = String(
      freshOrder.order_number || freshOrder.invoice_number || ''
    ).trim();
    const shortRef = rawOrderNum ? `#${rawOrderNum}` : `#${String(orderId).slice(0, 8)}`;

    // Embed charge fields inside items[0] too so PocketBase always persists them even before schema sync
    const updatedItemsWithFees =
      Array.isArray(freshOrder.items) && freshOrder.items.length > 0
        ? freshOrder.items.map((it: any, idx: number) =>
            idx === 0
              ? {
                  ...it,
                  buyerFee,
                  buyer_fee: buyerFee,
                  sellerFee,
                  seller_fee: sellerFee,
                  naznetEarnings,
                  naznet_earnings: naznetEarnings,
                  escrow_released_amount: amount,
                }
              : it
          )
        : undefined;

    // 4. Update order status + Transaction Charges fields in PocketBase BEFORE crediting Seller
    const orderUpdateRes = await updateOrderClaimSchemaAdaptive(orderId, {
      status: 'COMPLETED',
      escrow_status: isAdminRelease ? 'RELEASED_BY_ADMIN' : 'released',
      released_at: nowIso,
      released_by: enteredBy || resolvedOwnerId || (isAdminRelease ? 'admin' : 'seller'),
      is_claimed: true,
      claimed_at: nowIso,
      escrow_claimed: true,
      escrow_claimed_at: nowIso,
      escrow_released_amount: amount,
      sellerFee,
      seller_fee: sellerFee,
      buyerFee,
      buyer_fee: buyerFee,
      naznetEarnings,
      naznet_earnings: naznetEarnings,
      ...(updatedItemsWithFees ? { items: updatedItemsWithFees } : {}),
      escrow_code_entered_by: enteredBy || resolvedOwnerId || 'seller',
      escrow_code_entered_at: nowIso,
    });

    if (orderUpdateRes.error) {
      return {
        success: false,
        message: orderUpdateRes.error.message || 'Unable to update order status in PocketBase.',
      };
    }

    // 5. Update PocketBase `shop_wallets` balance AND sync `shops` record (credit NET amount after Seller Charge)
    const prevWalletBal = existingWallet ? existingWallet.balance : readShopAvailableFromRow(freshShop);
    const prevShopBal = safeAmount(
      freshShop.shop_balance ?? freshShop.available_balance ?? freshShop.shop_available_balance ?? freshShop.balance,
      prevWalletBal
    );
    const prevDelivered = safeAmount(freshShop.delivered_earnings, 0);
    const prevPending = safeAmount(freshShop.pending_escrow ?? freshShop.pending_balance, 0);
    const prevLegacyBal = safeAmount(freshShop.balance, prevWalletBal);

    const nextAvailBal = prevWalletBal + amount;
    const nextShopBal = Math.max(prevShopBal + amount, nextAvailBal);
    const nextDelivered = prevDelivered + amount;
    const nextPending = Math.max(0, prevPending - grossShopEarnings);
    const nextLegacyBal = Math.max(prevLegacyBal + amount, nextAvailBal);

    const walletUpsertRes = await pbUpsertShopWalletBalance({
      shopId: targetShopId,
      userId: resolvedOwnerId,
      balance: nextAvailBal,
      status: 'active',
    });

    const shopCreditRes = await updateShopRowSchemaAdaptive(targetShopId, {
      shop_balance: nextShopBal,
      available_balance: nextAvailBal,
      shop_available_balance: nextAvailBal,
      balance: nextLegacyBal,
      delivered_earnings: nextDelivered,
      pending_escrow: nextPending,
      pending_balance: nextPending,
    });

    if (walletUpsertRes.error && shopCreditRes.error) {
      await updateOrderClaimSchemaAdaptive(orderId, {
        status: freshOrder.status || 'pending_escrow',
        escrow_status: freshOrder.escrow_status || 'pending_delivery',
        is_claimed: false,
        claimed_at: null,
        escrow_claimed: false,
        escrow_claimed_at: null,
        escrow_released_amount: 0,
        sellerFee: 0,
        seller_fee: 0,
        naznetEarnings: buyerFee,
        naznet_earnings: buyerFee,
      });
      return {
        success: false,
        message: `Failed to credit shop wallet: ${shopCreditRes.error.message}`,
      };
    }

    // 5b. Release held escrow counter on buyer's PocketBase user record (non-blocking)
    const buyerUserId = String(freshOrder.buyer_id || freshOrder.user_id || '').trim();
    if (buyerUserId && isValidUuid(buyerUserId)) {
      try {
        const currentAuthId = pb.authStore.record?.id ? String(pb.authStore.record.id) : '';
        const isCrossBuyer = Boolean(isAdminRelease || !currentAuthId || currentAuthId !== buyerUserId);
        const adminClient = isCrossBuyer ? await getAdminPocketBase() : null;
        let buyerRow: any = null;
        if (isCrossBuyer && adminClient) {
          buyerRow = await runAdminPbRequest(adminClient, (c) =>
            c.collection('users').getOne(buyerUserId)
          ).catch(() => null);
        } else {
          const { data } = await pbDb
            .from('users')
            .select('escrow_held')
            .eq('id', buyerUserId)
            .maybeSingle();
          buyerRow = data;
        }
        if (buyerRow && buyerRow.escrow_held !== undefined && buyerRow.escrow_held !== null) {
          const totalHeldRelease = resolveOrderTotalPaid(freshOrder) || grossShopEarnings;
          const nextBuyerHeld = Math.max(0, Number(buyerRow.escrow_held || 0) - totalHeldRelease);
          if (isCrossBuyer && adminClient) {
            await pbAdminUpdateRecord('users', buyerUserId, { escrow_held: nextBuyerHeld }).catch(() => {});
          } else {
            await pbDb
              .from('users')
              .update({ escrow_held: nextBuyerHeld })
              .eq('id', buyerUserId);
          }
        }
      } catch {
        // non-blocking
      }

      qualifyReferralAfterSaleInSupabase(buyerUserId, {
        forceOrderCompleted: true,
        orderId: String(orderId),
      }).catch((refErr) => {
        console.warn('Non-blocking referral qualification note after escrow claim:', refErr);
      });
    }

    // 6. Create `credit` record in PocketBase `wallet_transactions` (and Seller transaction entry for Admin Release)
    const prodTitle =
      freshOrder.product_name ||
      (Array.isArray(freshOrder.items) ? freshOrder.items[0]?.name || freshOrder.items[0]?.product_name : null) ||
      freshOrder.store_name ||
      'Market Item';

    const walletTxDescription = isAdminRelease
      ? sellerFee > 0
        ? `Escrow Released by Admin - Order ${shortRef} - ${prodTitle} (₦${grossShopEarnings.toLocaleString('en-NG')} - ₦${sellerFee.toLocaleString('en-NG')} Seller Fee)`
        : `Escrow Released by Admin - Order ${shortRef} - ${prodTitle}`
      : sellerFee > 0
      ? `Escrow claimed for Order ${shortRef} - ${prodTitle} (₦${grossShopEarnings.toLocaleString('en-NG')} - ₦${sellerFee.toLocaleString('en-NG')} Naznet Seller Charge)`
      : `Escrow claimed for Order ${shortRef} - ${prodTitle}`;

    try {
      await insertWalletTransactionAtomic({
        shopId: targetShopId,
        userId: resolvedOwnerId,
        orderId: String(orderId),
        type: 'credit',
        amount,
        balanceBefore: prevWalletBal,
        balanceAfter: nextAvailBal,
        status: 'completed',
        description: walletTxDescription,
      });
    } catch (auditErr) {
      console.warn('Non-blocking wallet transaction log note:', auditErr);
    }

    // Create explicit Seller Transaction record when released by Admin
    if (isAdminRelease && resolvedOwnerId && isValidUuid(resolvedOwnerId)) {
      try {
        const releaseRef = `RELEASE-ADMIN-${orderId}`;
        await pbInsertTransactionResilient({
          preferAdmin: true,
          fallbackType: 'shop_escrow_released',
          payload: {
            user_id: resolvedOwnerId,
            order_id: String(orderId),
            type: 'shop_escrow_released',
            title: `Escrow Released by Admin - Order ${shortRef}`,
            service: `Escrow Released by Admin - Order ${shortRef}`,
            shop_name: freshShop.name || freshOrder.store_name || 'Shop',
            details:
              sellerFee > 0
                ? `Credited +₦${amount.toLocaleString('en-NG')} to ${freshShop.name} Shop Wallet (₦${grossShopEarnings.toLocaleString('en-NG')} - ₦${sellerFee.toLocaleString('en-NG')} Seller Fee)`
                : `Credited +₦${amount.toLocaleString('en-NG')} to ${freshShop.name} Shop Wallet`,
            description: `Escrow Released by Admin - Order ${shortRef} (+₦${amount.toLocaleString('en-NG')})`,
            amount: Math.abs(amount),
            profit: sellerFee,
            provider_cost: 0,
            status: 'Successful',
            reference: releaseRef,
            idempotency_key: releaseRef,
            created_at: nowIso,
          },
        });
      } catch (sellerTxErr) {
        console.warn('Non-blocking admin release seller transaction note:', sellerTxErr);
      }
    }

    purgeLegacyShopLocalStorage(targetShopId, resolvedOwnerId);

    // 7. Sync any linked Invoice + Buyer Transaction rows to "Completed - Delivered"
    const verifiedCodeUsed =
      String(secretKeyInput || '').trim() ||
      String(freshOrder.escrow_code || freshOrder.escrow_secret_key || freshOrder.secret_key || '').trim() ||
      null;
    await syncLinkedInvoiceAfterOrderClaim({
      orderRow: freshOrder,
      releaseAmount: amount,
      nowIso,
      escrowCode: verifiedCodeUsed,
      shopName: freshShop.name,
      sellerFee,
      buyerFee,
      naznetEarnings,
      isAdminRelease,
    });

    // 8. Auto-deduct product stock on escrow completion (non-blocking)
    try {
      const isInvoiceLinked =
        Boolean(freshOrder.invoice_number) || rawOrderNum.toUpperCase().startsWith('INV-');
      const stockRef = isInvoiceLinked
        ? rawOrderNum.toUpperCase().startsWith('INV-')
          ? rawOrderNum
          : `INV-${rawOrderNum}`
        : shortRef;

      const saleItems: SaleStockLineItem[] =
        Array.isArray(freshOrder.items) && freshOrder.items.length > 0
          ? freshOrder.items.map((it: any) => ({
              productId: it?.productId ?? it?.product_id ?? it?.id ?? null,
              name: it?.name || it?.product_name || freshOrder.product_name || null,
              qty: Number(it?.qty ?? it?.quantity ?? 1) || 1,
            }))
          : [
              {
                productId: freshOrder.product_id ?? null,
                name: freshOrder.product_name || null,
                qty: Number(freshOrder.quantity ?? 1) || 1,
              },
            ];

      const firstIt =
        Array.isArray(freshOrder.items) && freshOrder.items.length > 0 ? freshOrder.items[0] : null;
      const rawInvNum = String(freshOrder.invoice_number || firstIt?.invoice_number || '').trim();

      await deductStockForCompletedSale({
        shopId: targetShopId,
        reference: stockRef,
        altReferences: [
          String(freshOrder.id || ''),
          rawOrderNum,
          rawInvNum,
          firstIt?.reference ? String(firstIt.reference) : null,
        ],
        referenceType: isInvoiceLinked ? 'invoice' : 'order',
        items: saleItems,
        completedAt: nowIso,
      });
    } catch (stockErr) {
      console.warn('Non-blocking order stock deduction note:', stockErr);
    }

    // 9. Automatically calculate & credit Staff Referral Commission from Naznet Seller Fee (idempotent by orderId)
    if (sellerFee > 0) {
      try {
        await settleStaffCommissionForOrder({
          orderId: String(freshOrder.id || orderId),
          orderRef: shortRef,
          shopId: targetShopId,
          shopName: String(freshShop.name || freshOrder.store_name || 'Vendor Shop'),
          orderAmount: grossShopEarnings,
          sellerFee,
          referredByStaffId: String(
            freshShop.referredByStaffId || freshShop.referredBy || freshShop.referred_by || ''
          ).trim(),
          referredByStaffCode: String(
            freshShop.referredByStaffCode || freshShop.referredByCode || ''
          ).trim(),
        });
      } catch (staffCommErr) {
        console.warn('Non-blocking staff referral commission note:', staffCommErr);
      }
    }

    const verifiedWallet = await pbGetShopWallet(targetShopId);
    const verifiedAvail =
      verifiedWallet && verifiedWallet.balance > 0 ? verifiedWallet.balance : nextAvailBal;

    return {
      success: true,
      grossShopEarnings,
      sellerFee,
      buyerFee,
      naznetEarnings,
      amountCredited: amount,
      deliveryFeeToNaznet,
      newAvailableBalance: verifiedAvail,
      message: isAdminRelease
        ? `₦${amount.toLocaleString('en-NG')} Released to ${freshShop.name || freshOrder.store_name || 'Merchant'} Successfully`
        : sellerFee > 0
        ? `₦${amount.toLocaleString('en-NG')} credited to Shop Balance (₦${grossShopEarnings.toLocaleString('en-NG')} - ₦${sellerFee.toLocaleString('en-NG')} Naznet Seller Charge)${deliveryFeeToNaznet > 0 ? ` • Delivery ₦${deliveryFeeToNaznet.toLocaleString('en-NG')} to Naznet` : ''}`
        : deliveryFeeToNaznet > 0
        ? formatClaimSplitConfirmation(amount, deliveryFeeToNaznet)
        : `₦${amount.toLocaleString('en-NG')} claimed successfully (Items only)`,
      migrationSqlNeeded: false,
    };
  } finally {
    inFlightClaimOrderIds.delete(orderId);
  }
}

/**
 * Reconcile any uncredited claimed orders for a shop in PocketBase (`shop_wallets` + `wallet_transactions`).
 */
export async function repairUncreditedClaimedOrdersForShop(params: {
  shopId: string;
  ownerId: string;
  shopName: string;
}): Promise<RepairClaimedOrdersResult> {
  const { shopId } = params;
  if (!shopId || !isValidUuid(shopId)) {
    return { repairedCount: 0, repairedAmount: 0, repairedOrderIds: [], message: '', migrationSqlNeeded: false };
  }

  const existingPromise = inFlightRepairByShop.get(shopId);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = runRepairUncreditedClaimedOrdersForShop(params).finally(() => {
    inFlightRepairByShop.delete(shopId);
  });
  inFlightRepairByShop.set(shopId, promise);
  return promise;
}

async function runRepairUncreditedClaimedOrdersForShop(params: {
  shopId: string;
  ownerId: string;
  shopName: string;
}): Promise<RepairClaimedOrdersResult> {
  const { shopId, ownerId, shopName } = params;
  if (!shopId || !isValidUuid(shopId)) {
    return { repairedCount: 0, repairedAmount: 0, repairedOrderIds: [], message: '', migrationSqlNeeded: false };
  }

  const allOrders = await fetchRawSellerOrderRowsFromSupabase(ownerId, shopId);
  const shopOrders = allOrders.filter(
    (o: any) => isMarketEscrowOrderRow(o) && doesOrderBelongToShop(o, shopId, ownerId, shopName)
  );

  if (shopOrders.length === 0) {
    return { repairedCount: 0, repairedAmount: 0, repairedOrderIds: [], message: '', migrationSqlNeeded: false };
  }

  // Load existing PocketBase `wallet_transactions` credits to guarantee idempotency
  const claimedOrderIdSet = new Set<string>();
  const existingWalletTxs = await pbFetchWalletTransactions(shopId);
  existingWalletTxs.forEach((row) => {
    if (isCreditWalletTxType(row.type) && row.status !== 'pending') {
      const ordRef = String(row.order || row.order_id || '').trim();
      if (ordRef) claimedOrderIdSet.add(ordRef);
    }
  });

  if (ownerId && isValidUuid(ownerId)) {
    const { data: fallbackTxs } = await pbDb
      .from('transactions')
      .select('reference, type')
      .eq('user_id', ownerId)
      .ilike('reference', 'ESCROW-CLAIM-%');

    if (Array.isArray(fallbackTxs)) {
      fallbackTxs.forEach((row: any) => {
        const ref = String(row?.reference || '');
        if (ref.startsWith('ESCROW-CLAIM-')) {
          claimedOrderIdSet.add(ref.replace('ESCROW-CLAIM-', ''));
        }
      });
    }
  }

  // Heal any claimed invoice orders whose linked `invoices` row stayed stuck at pending_escrow
  const alreadyClaimedOrdersWithInvoices = shopOrders.filter((o: any) => {
    const statusLower = String(o?.status || '').toLowerCase();
    const isClaimed =
      o?.escrow_claimed === true ||
      statusLower === 'claimed' ||
      statusLower === 'delivered' ||
      statusLower === 'completed';
    if (!isClaimed) return false;
    const firstIt = Array.isArray(o?.items) && o.items.length > 0 ? o.items[0] : null;
    const invRef = String(o?.invoice_number || o?.order_number || firstIt?.invoice_number || '').trim();
    return Boolean(invRef && /^INV-/i.test(invRef));
  });

  if (alreadyClaimedOrdersWithInvoices.length > 0) {
    const invRefs = Array.from(
      new Set(
        alreadyClaimedOrdersWithInvoices.map((o: any) => {
          const firstIt = Array.isArray(o?.items) && o.items.length > 0 ? o.items[0] : null;
          return String(o?.invoice_number || o?.order_number || firstIt?.invoice_number || '').trim();
        })
      )
    );
    const { data: linkedInvs } = await pbDb
      .from('invoices')
      .select('id, invoice_number, status, escrow_status, escrow_claimed')
      .in('invoice_number', invRefs);

    const stuckInvoiceSet = new Set(
      (linkedInvs || [])
        .filter(
          (iv: any) =>
            iv?.escrow_claimed !== true ||
            String(iv?.escrow_status || '').toLowerCase() !== 'released' ||
            String(iv?.status || '').toLowerCase() !== 'completed'
        )
        .map((iv: any) => String(iv.invoice_number))
    );

    if (stuckInvoiceSet.size > 0) {
      for (const ord of alreadyClaimedOrdersWithInvoices) {
        const firstIt = Array.isArray(ord?.items) && ord.items.length > 0 ? ord.items[0] : null;
        const invRef = String(ord?.invoice_number || ord?.order_number || firstIt?.invoice_number || '').trim();
        if (!stuckInvoiceSet.has(invRef)) continue;
        await syncLinkedInvoiceAfterOrderClaim({
          orderRow: ord,
          releaseAmount: resolveOrderEscrowAmount(ord),
          nowIso: ord.escrow_claimed_at || new Date().toISOString(),
          escrowCode: ord.escrow_code || ord.escrow_secret_key || ord.secret_key || null,
          shopName,
        });
      }
    }
  }

  const stuckOrders = shopOrders.filter((o: any) => {
    const oid = String(o?.id || '');
    const invNum = String(o?.invoice_number || o?.order_number || '');
    if (!oid || claimedOrderIdSet.has(oid) || (invNum && claimedOrderIdSet.has(invNum))) return false;

    const statusLower = String(o?.status || '').toLowerCase();
    const isMarkedClaimed = statusLower === 'claimed' || o?.escrow_claimed === true;
    const isKnownStuckRef =
      oid.toLowerCase().startsWith('ed4b8286') &&
      (statusLower === 'delivered' || statusLower === 'claimed' || statusLower === 'completed');

    return isMarkedClaimed || isKnownStuckRef;
  });

  if (stuckOrders.length === 0) {
    return {
      repairedCount: 0,
      repairedAmount: 0,
      repairedOrderIds: [],
      message: '',
      migrationSqlNeeded: false,
    };
  }

  const [{ data: freshShop }, existingWallet] = await Promise.all([
    pbDb.from('shops').select('*').eq('id', shopId).maybeSingle(),
    pbGetShopWallet(shopId),
  ]);

  if (!freshShop) {
    return { repairedCount: 0, repairedAmount: 0, repairedOrderIds: [], message: '', migrationSqlNeeded: false };
  }

  let runningAvail = existingWallet ? existingWallet.balance : readShopAvailableFromRow(freshShop);
  let runningShopBal = safeAmount(
    freshShop.shop_balance ?? freshShop.available_balance ?? freshShop.shop_available_balance ?? freshShop.balance,
    runningAvail
  );
  let runningDelivered = safeAmount(freshShop.delivered_earnings, 0);
  let runningLegacyBal = safeAmount(freshShop.balance, runningAvail);
  let totalRepairedAmt = 0;
  const repairedIds: string[] = [];

  for (const ord of stuckOrders) {
    const oid = String(ord.id);
    const amt = resolveOrderEscrowAmount(ord);
    if (amt <= 0) continue;

    const balBefore = runningAvail;
    const balAfter = runningAvail + amt;

    const prodTitle =
      ord.product_name ||
      (Array.isArray(ord.items) ? ord.items[0]?.name || ord.items[0]?.product_name : null) ||
      ord.store_name ||
      'Market Item';

    const txRes = await insertWalletTransactionAtomic({
      shopId,
      userId: ownerId || freshShop.owner_id,
      orderId: oid,
      type: 'credit',
      amount: amt,
      balanceBefore: balBefore,
      balanceAfter: balAfter,
      status: 'completed',
      description: `Escrow credit for Order #${oid.slice(0, 8)} - ${prodTitle}`,
    });

    if (txRes.error) continue;

    runningAvail = balAfter;
    runningShopBal += amt;
    runningDelivered += amt;
    runningLegacyBal += amt;
    totalRepairedAmt += amt;
    repairedIds.push(oid);

    await updateOrderClaimSchemaAdaptive(oid, {
      status: 'claimed',
      escrow_claimed: true,
      escrow_claimed_at: ord.escrow_claimed_at || new Date().toISOString(),
      escrow_released_amount: amt,
    });
  }

  if (repairedIds.length > 0) {
    await pbUpsertShopWalletBalance({
      shopId,
      userId: ownerId || freshShop.owner_id,
      balance: runningAvail,
      status: 'active',
    });

    await updateShopRowSchemaAdaptive(shopId, {
      shop_balance: runningShopBal,
      available_balance: runningAvail,
      shop_available_balance: runningAvail,
      balance: runningLegacyBal,
      delivered_earnings: runningDelivered,
    });
  }

  const msg =
    totalRepairedAmt > 0
      ? `Credited ₦${totalRepairedAmt.toLocaleString('en-NG')} to your Shop Wallet`
      : '';

  if (msg) {
    pendingRepairToastByShop.set(shopId, msg);
  }

  return {
    repairedCount: repairedIds.length,
    repairedAmount: totalRepairedAmt,
    repairedOrderIds: repairedIds,
    message: msg,
    migrationSqlNeeded: false,
  };
}

/**
 * Computes live Shop Wallet 100% from PocketBase (`shop_wallets` + `wallet_transactions` + `orders` + `shops`).
 */
export async function fetchShopAvailableBalanceFromPocketBase(params: {
  shopId: string;
  ownerId: string;
  shopName: string;
}): Promise<ShopBalanceSnapshot> {
  const { shopId, ownerId, shopName } = params;
  purgeLegacyShopLocalStorage(shopId, ownerId);

  // 1. Read authoritative PocketBase `shop_wallets` record and `shops` record in parallel
  const [shopWalletRec, shopRes, walletTxs, allOrders] = await Promise.all([
    shopId && isValidUuid(shopId) ? pbGetShopWallet(shopId) : Promise.resolve(null),
    shopId && isValidUuid(shopId)
      ? pbDb.from('shops').select('*').eq('id', shopId).maybeSingle()
      : Promise.resolve({ data: null }),
    shopId && isValidUuid(shopId) ? pbFetchWalletTransactions(shopId) : Promise.resolve([]),
    ownerId || shopId ? fetchRawSellerOrderRowsFromSupabase(ownerId, shopId) : Promise.resolve([]),
  ]);

  const shopRow: any = (shopRes as any)?.data || null;

  const shopOrders = allOrders.filter(
    (o: any) =>
      isMarketEscrowOrderRow(o) &&
      doesOrderBelongToShop(o, shopId, ownerId, shopName) &&
      !isSelfOrderRow(o, ownerId || shopRow?.owner_id, shopRow?.phone)
  );

  const pendingEscrowFromOrders = shopOrders
    .filter((o: any) => isPendingOrderStatus(o.status, o.escrow_status, o.escrow_claimed || o.is_claimed))
    .reduce((sum: number, o: any) => sum + resolveOrderEscrowAmount(o), 0);

  const claimedOrdersSum = shopOrders
    .filter((o: any) => isClaimedOrDeliveredStatus(o.status, o.escrow_status, o.escrow_claimed || o.is_claimed))
    .reduce((sum: number, o: any) => sum + resolveOrderEscrowAmount(o), 0);

  // Fallback read from `transactions` for historical withdrawals/claims if `wallet_transactions` is empty
  let fallbackClaimTotal = 0;
  let fallbackWithdrawRows: any[] = [];
  if (walletTxs.length === 0 && ownerId && isValidUuid(ownerId)) {
    const { data: fallbackTxs } = await pbDb
      .from('transactions')
      .select('id, amount, reference, service, details, status, created_at, type')
      .eq('user_id', ownerId)
      .order('created_at', { ascending: false });

    const allFallback = Array.isArray(fallbackTxs) ? fallbackTxs : [];
    fallbackClaimTotal = allFallback
      .filter((t: any) => String(t.type || '').toUpperCase() === 'ESCROW_CLAIM')
      .reduce((s: number, t: any) => s + safeAmount(t.amount, 0), 0);

    fallbackWithdrawRows = allFallback.filter(
      (t: any) =>
        (String(t.type || '').toUpperCase() === 'SHOP_WALLET_WITHDRAW' ||
          String(t.type || '').toUpperCase() === 'SHOP_WITHDRAW_CREDIT') &&
        String(t.status || '').toLowerCase() === 'completed'
    );
  }

  // Compute totals from PocketBase `wallet_transactions` (`credit` & `debit`) + `shop_wallets`
  const completedCredits = walletTxs.filter(
    (t) => isCreditWalletTxType(t.type) && String(t.status || 'completed').toLowerCase() !== 'pending'
  );
  const claimTxsSum = completedCredits.reduce((sum, t) => sum + safeAmount(t.amount, 0), 0);
  const shopDeliveredCol = safeAmount(shopRow?.delivered_earnings, 0);

  const debitTxs = walletTxs.filter(
    (t) => isDebitWalletTxType(t.type) && String(t.status || 'completed').toLowerCase() !== 'cancelled'
  );
  const debitTxsSum = debitTxs.reduce((sum, t) => sum + safeAmount(t.amount, 0), 0);
  const shopWithdrawnCol = safeAmount(shopRow?.total_withdrawn, 0);

  const rawWithdrawn =
    debitTxsSum > 0
      ? debitTxsSum
      : fallbackWithdrawRows.length > 0
      ? fallbackWithdrawRows.reduce((s: number, t: any) => s + Math.abs(safeAmount(t.amount, 0)), 0)
      : shopWithdrawnCol;

  const rowAvailBal = readShopAvailableFromRow(shopRow);
  const fallbackComputedAvail = Math.max(
    0,
    Math.max(claimTxsSum, fallbackClaimTotal, claimedOrdersSum) - rawWithdrawn
  );

  // Authoritative Available Balance: PocketBase `shop_wallets.balance` first, then `shops` balance, then computed
  const availableBalance =
    shopWalletRec !== null
      ? safeAmount(shopWalletRec.balance, 0)
      : rowAvailBal > 0
      ? rowAvailBal
      : fallbackComputedAvail;

  const shopBalance = availableBalance;

  const completedOrdersTotal =
    claimTxsSum > 0
      ? claimTxsSum
      : fallbackClaimTotal > 0
      ? fallbackClaimTotal
      : claimedOrdersSum > 0
      ? claimedOrdersSum
      : shopDeliveredCol > 0
      ? shopDeliveredCol
      : availableBalance;

  const withdrawnTotal = rawWithdrawn;

  const withdrawals =
    debitTxs.length > 0
      ? debitTxs.map((w) => ({
          id: w.id,
          amount: safeAmount(w.amount, 0),
          reference: w.order || w.order_id || `WDR-${w.id.slice(0, 8)}`,
          service: 'Withdraw from My Shop to Main Wallet',
          details: w.description || 'Shop wallet withdrawal to Main Wallet',
          status: w.status || 'completed',
          created_at: w.created || w.created_at,
        }))
      : fallbackWithdrawRows.map((w: any) => ({
          id: String(w.id),
          amount: Math.abs(safeAmount(w.amount, 0)),
          reference: String(w.reference || ''),
          service: String(w.service || 'Withdraw from My Shop to Main Wallet'),
          details: String(w.details || ''),
          status: String(w.status || 'completed'),
          created_at: String(w.created_at || w.created || ''),
        }));

  // Keep shops.pending_escrow aligned with actual pending orders
  if (shopRow && Object.prototype.hasOwnProperty.call(shopRow, 'pending_escrow')) {
    const currentDbPending = safeAmount(shopRow.pending_escrow, 0);
    if (Math.abs(currentDbPending - pendingEscrowFromOrders) > 0.01) {
      updateShopRowSchemaAdaptive(shopId, {
        pending_escrow: pendingEscrowFromOrders,
        pending_balance: pendingEscrowFromOrders,
      }).catch(() => {});
    }
  }

  return {
    availableBalance,
    shopBalance,
    completedOrdersTotal,
    pendingEscrowTotal: pendingEscrowFromOrders,
    withdrawnTotal,
    hasShopAvailableColumn: true,
    migrationSqlNeeded: false,
    walletTransactions: walletTxs,
    withdrawals,
  };
}

// Keep backward-compatible export alias for existing imports
export const fetchShopAvailableBalanceFromSupabase = fetchShopAvailableBalanceFromPocketBase;

/**
 * Atomic withdrawal from My Shop -> Main Wallet in PocketBase:
 * - Reads authoritative balance from PocketBase `shop_wallets` (falling back to `shops`).
 * - Deducts balance in `shop_wallets` and syncs `shops`.
 * - Creates a `debit` record in PocketBase `wallet_transactions`.
 * - Credits main wallet (`transactions` SHOP_WITHDRAW_CREDIT + `users.wallet_balance`).
 * - Rolls back `shop_wallets`, `shops`, and `wallet_transactions` if main wallet credit fails.
 */
export async function withdrawShopToMainWalletAtomic(params: {
  shopId: string;
  shopName: string;
  ownerId: string;
  ownerPhone?: string;
  amount: number;
}): Promise<AtomicShopWithdrawResult> {
  const { shopId, shopName, ownerId, ownerPhone, amount } = params;

  if (!ownerId || !shopId) {
    return { success: false, error: 'Merchant account not verified in database.' };
  }
  const freezeCheck = await fetchUserFreezeStatusFromSupabase(ownerId);
  if (freezeCheck.isFrozen) {
    return {
      success: false,
      error: `Account Frozen: ${freezeCheck.frozenReason || 'Withdrawals are disabled while your account is frozen.'}`,
    };
  }
  const cleanAmount = safeAmount(amount, 0);
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
    return { success: false, error: 'Please enter a valid withdrawal amount greater than ₦0.' };
  }

  // 1. Read authoritative PocketBase `shop_wallets` & `shops` records
  const [existingWallet, { data: freshShop, error: shopFetchErr }] = await Promise.all([
    pbGetShopWallet(shopId),
    pbDb.from('shops').select('*').eq('id', shopId).maybeSingle(),
  ]);

  if (shopFetchErr || !freshShop) {
    return { success: false, error: shopFetchErr?.message || 'Unable to load shop balance.' };
  }

  const prevAvail = existingWallet ? existingWallet.balance : readShopAvailableFromRow(freshShop);
  if (prevAvail <= 0) {
    return { success: false, error: 'No funds to withdraw' };
  }
  if (cleanAmount > prevAvail) {
    return { success: false, error: 'Insufficient shop balance' };
  }

  const prevShopBal = safeAmount(freshShop.shop_balance ?? prevAvail, prevAvail);
  const prevLegacyBal = safeAmount(freshShop.balance ?? prevAvail, prevAvail);
  const prevWithdrawn = safeAmount(freshShop.total_withdrawn, 0);

  const nextAvail = Math.max(0, prevAvail - cleanAmount);
  const nextShopBal = Math.max(0, prevShopBal - cleanAmount);
  const nextLegacyBal = Math.max(0, prevLegacyBal - cleanAmount);
  const nextWithdrawn = prevWithdrawn + cleanAmount;

  const shopSnapshotBefore = {
    shop_balance: freshShop.shop_balance ?? prevShopBal,
    available_balance: freshShop.available_balance ?? prevAvail,
    shop_available_balance: freshShop.shop_available_balance ?? prevAvail,
    balance: freshShop.balance ?? prevLegacyBal,
    total_withdrawn: freshShop.total_withdrawn ?? prevWithdrawn,
  };

  const ts = Date.now();
  const baseRef = `WDR-${ts}`;
  const creditTxRef = `${baseRef}-CREDIT`;
  const nowIso = new Date().toISOString();

  let insertedWalletTxId: string | null = null;
  let insertedCreditTxId: string | null = null;
  let shopWalletUpdated = false;
  let shopUpdated = false;

  const rollback = async () => {
    if (shopWalletUpdated) {
      await pbUpsertShopWalletBalance({
        shopId,
        userId: ownerId,
        balance: prevAvail,
        status: 'active',
      }).catch(() => {});
    }
    if (shopUpdated) {
      await updateShopRowSchemaAdaptive(shopId, shopSnapshotBefore).catch(() => {});
    }
    if (insertedWalletTxId) {
      try {
        await runPbRequest((client) =>
          client.collection('wallet_transactions').delete(insertedWalletTxId!)
        );
      } catch {
        // best effort rollback
      }
    }
    if (insertedCreditTxId) {
      try {
        const { error: delCredErr } = await pbDb
          .from('transactions')
          .delete()
          .eq('id', insertedCreditTxId);
        if (delCredErr) {
          await pbDb
            .from('transactions')
            .update({ status: 'rolled_back' })
            .eq('id', insertedCreditTxId);
        }
      } catch {
        // best effort rollback
      }
    }
  };

  try {
    // 2. Deduct balance in PocketBase `shop_wallets` AND sync `shops`
    const walletUpdRes = await pbUpsertShopWalletBalance({
      shopId,
      userId: ownerId,
      balance: nextAvail,
      status: 'active',
    });
    if (!walletUpdRes.error) {
      shopWalletUpdated = true;
    }

    const shopUpdRes = await updateShopRowSchemaAdaptive(shopId, {
      available_balance: nextAvail,
      shop_balance: nextShopBal,
      shop_available_balance: nextAvail,
      balance: nextLegacyBal,
      total_withdrawn: nextWithdrawn,
    });

    if (walletUpdRes.error && shopUpdRes.error) {
      await rollback();
      return { success: false, error: `Shop balance update failed: ${shopUpdRes.error.message}` };
    }
    if (!shopUpdRes.error) {
      shopUpdated = true;
    }

    // 3. Create `debit` record in PocketBase `wallet_transactions`
    const wTxRes = await insertWalletTransactionAtomic({
      shopId,
      userId: ownerId,
      orderId: baseRef,
      type: 'debit',
      amount: cleanAmount,
      balanceBefore: prevAvail,
      balanceAfter: nextAvail,
      status: 'completed',
      description: `Withdrawn ₦${cleanAmount.toLocaleString('en-NG')} from ${shopName} to Main Wallet`,
    });

    if (wTxRes.error) {
      await rollback();
      return {
        success: false,
        error: `Shop withdrawal log failed (rolled back): ${wTxRes.error.message}`,
      };
    }
    if (!wTxRes.usedFallbackTx) {
      insertedWalletTxId = wTxRes.id;
    }

    // 4. Credit Main Wallet (`transactions` SHOP_WITHDRAW_CREDIT + `users.wallet_balance`)
    const { data: creditTxData, error: creditTxErr } = await pbDb
      .from('transactions')
      .insert({
        user_id: ownerId,
        user_phone: ownerPhone || null,
        type: 'SHOP_WITHDRAW_CREDIT',
        service: 'Credit from My Shop Withdraw',
        details: `Credited ₦${cleanAmount.toLocaleString('en-NG')} from ${shopName}`,
        amount: Math.abs(cleanAmount),
        profit: 0,
        provider_cost: 0,
        status: 'completed',
        reference: creditTxRef,
        created_at: nowIso,
      })
      .select('id')
      .single();

    if (creditTxErr || !creditTxData?.id) {
      await rollback();
      return {
        success: false,
        error: `Main wallet credit failed (rolled back): ${creditTxErr?.message || 'Database error'}`,
      };
    }
    insertedCreditTxId = String(creditTxData.id);

    const newWalletBalance = await fetchUserCalculatedBalance(ownerId);
    const { error: userUpdErr } = await pbDb
      .from('users')
      .update({ wallet_balance: newWalletBalance })
      .eq('id', ownerId);

    if (userUpdErr) {
      await rollback();
      return {
        success: false,
        error: `Wallet balance update failed (rolled back): ${userUpdErr.message}`,
      };
    }

    purgeLegacyShopLocalStorage(shopId, ownerId);

    return {
      success: true,
      reference: baseRef,
      newShopBalance: nextAvail,
      newWalletBalance,
    };
  } catch (err: any) {
    await rollback();
    return {
      success: false,
      error: err?.message || 'Withdrawal failed and was rolled back.',
    };
  }
}

/**
 * Admin Recovery: Reconcile any uncredited claimed orders across shops in PocketBase.
 */
export async function fixMissingShopWithdrawalsInSupabase(): Promise<FixMissingWithdrawalsResult> {
  const refundedNames: string[] = [];
  let refundedCount = 0;
  let totalRefunded = 0;

  const [{ data: usersRows }, { data: shopsRows }] = await Promise.all([
    pbDb.from('users').select('id, full_name, phone, email, wallet_balance'),
    pbDb.from('shops').select('*'),
  ]);

  const usersList = usersRows || [];
  const shopsList = shopsRows || [];

  for (const s of shopsList) {
    const res = await repairUncreditedClaimedOrdersForShop({
      shopId: s.id,
      ownerId: s.owner_id,
      shopName: s.name || 'Shop',
    });
    if (res.repairedCount > 0) {
      const owner = usersList.find((u: any) => String(u.id) === String(s.owner_id));
      const label = owner?.full_name || s.name || String(s.id);
      if (!refundedNames.includes(label)) refundedNames.push(label);
      refundedCount += res.repairedCount;
      totalRefunded += res.repairedAmount;
    }
  }

  if (refundedCount === 0) {
    return {
      success: true,
      refundedCount: 0,
      totalRefunded: 0,
      refundedNames: [],
      message: 'All claimed orders & shop wallet balances are already reconciled.',
    };
  }

  return {
    success: true,
    refundedCount,
    totalRefunded,
    refundedNames,
    message: `Repaired ₦${totalRefunded.toLocaleString('en-NG')} across ${refundedNames.join(', ')}`,
  };
}

export interface CancelEscrowOrderResult {
  success: boolean;
  refundedAmount: number;
  releasedItemsCount: number;
  message: string;
}

const inFlightCancelOrderIds = new Set<string>();

/**
 * SINGLE SOURCE OF REFUND — ONE CANONICAL FUNCTION FOR ALL CANCELLATIONS
 * Seller Cancel, Buyer Cancel, and Admin Cancel MUST all call `refundEscrow()` ONLY.
 * Strictly idempotent: checks order status + refundProcessed + idempotencyKey ("REFUND-" + orderId),
 * locks order BEFORE crediting Buyer once with exact `totalPaid` (Items + Delivery + Buyer Fee),
 * and NEVER touches Seller Wallet or creates a negative Seller debit transaction.
 */
export async function refundEscrow(params: {
  orderId: string;
  cancelledBy: 'buyer' | 'seller' | 'admin';
  sellerId?: string;
  reason?: string;
}): Promise<CancelEscrowOrderResult & { alreadyRefunded?: boolean }> {
  const { orderId, cancelledBy, sellerId, reason } = params;
  if (!orderId || !isValidUuid(orderId)) {
    return {
      success: false,
      refundedAmount: 0,
      releasedItemsCount: 0,
      message: 'Invalid order ID.',
    };
  }

  // Guard 1: Prevent rapid double-click / concurrent cancel race conditions immediately
  if (inFlightCancelOrderIds.has(orderId)) {
    return {
      success: false,
      alreadyRefunded: true,
      refundedAmount: 0,
      releasedItemsCount: 0,
      message: 'Already Refunded',
    };
  }

  inFlightCancelOrderIds.add(orderId);
  try {
    // Guard 2: Fetch live order from PocketBase and verify not already cancelled/refunded
    const { data: freshOrder, error: fetchErr } = await pbDb
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle();

    if (fetchErr || !freshOrder) {
      return {
        success: false,
        refundedAmount: 0,
        releasedItemsCount: 0,
        message: fetchErr?.message || 'Order not found.',
      };
    }

    const rawStatus = String(freshOrder.status || '').trim().toLowerCase();
    const rawEscrowStatus = String(freshOrder.escrow_status || '').trim().toUpperCase();
    if (
      isCancelledOrderStatus(freshOrder.status, freshOrder.escrow_status) ||
      freshOrder.refundProcessed === true ||
      freshOrder.refund_processed === true ||
      rawEscrowStatus === 'REFUNDED'
    ) {
      return {
        success: false,
        alreadyRefunded: true,
        refundedAmount: 0,
        releasedItemsCount: 0,
        message: 'Already Refunded',
      };
    }

    if (
      freshOrder.escrow_claimed === true ||
      freshOrder.is_claimed === true ||
      rawStatus === 'claimed' ||
      rawStatus === 'completed' ||
      rawStatus === 'delivered'
    ) {
      return {
        success: false,
        refundedAmount: 0,
        releasedItemsCount: 0,
        message: 'Cannot cancel an order whose Escrow has already been released.',
      };
    }

    const firstIt =
      Array.isArray(freshOrder.items) && freshOrder.items.length > 0 ? freshOrder.items[0] : null;
    const paymentMethodLower = String(
      freshOrder.payment_method || firstIt?.payment_method || ''
    )
      .trim()
      .toLowerCase();
    const isCodOrder =
      rawStatus === 'pending_cod' ||
      rawStatus === 'cod' ||
      paymentMethodLower === 'cash_on_delivery' ||
      paymentMethodLower === 'cod' ||
      (freshOrder.escrow_total !== undefined &&
        freshOrder.escrow_total !== null &&
        Number(freshOrder.escrow_total) === 0 &&
        paymentMethodLower !== 'escrow');

    const buyerUuid = String(
      freshOrder.buyer_id || freshOrder.user_id || freshOrder.customer_id || firstIt?.buyer_id || ''
    ).trim();
    const buyerPhone = String(
      freshOrder.buyer_phone || freshOrder.customer_phone || firstIt?.buyer_phone || ''
    ).trim();
    const rawOrdNum = String(freshOrder.order_number || firstIt?.reference || '').trim();
    const rawInvNum = String(freshOrder.invoice_number || firstIt?.invoice_number || '').trim();
    const displayOrdCode = rawOrdNum || `ORD-${orderId.slice(0, 8).toUpperCase()}`;
    const resolvedShopName = String(
      freshOrder.store_name || firstIt?.shop_name || 'Naznet Market'
    ).trim();
    const resolvedSellerId = String(
      sellerId || freshOrder.seller_id || freshOrder.merchant_id || firstIt?.seller_id || ''
    ).trim();

    // Canonical Transaction Idempotency Key: "REFUND-" + orderId
    const idempotencyKey = `REFUND-${orderId}`;
    const legacyRefundKeys = Array.from(
      new Set(
        [
          idempotencyKey,
          `REFUND-${displayOrdCode}`,
          `REFUND-ORD-${orderId.slice(0, 8).toUpperCase()}`,
          rawInvNum ? `REFUND-${rawInvNum}` : '',
        ].filter(Boolean)
      )
    );

    const currentAuthId = pb.authStore.record?.id ? String(pb.authStore.record.id) : '';
    const isCrossUser = Boolean(buyerUuid && (!currentAuthId || currentAuthId !== buyerUuid));
    const adminClient = isCrossUser ? await getAdminPocketBase() : null;

    // Guard 3: Check PocketBase `transactions` for existing refund with this idempotencyKey BEFORE mutating anything
    if (buyerUuid && isValidUuid(buyerUuid) && !isCodOrder) {
      try {
        let existingRefundRows: any[] = [];
        if (isCrossUser && adminClient) {
          const refFilter = legacyRefundKeys
            .map((k) => `reference="${escapePbFilterValue(k)}" || idempotency_key="${escapePbFilterValue(k)}"`)
            .join(' || ');
          const res = await runAdminPbRequest(adminClient, (c) =>
            c.collection('transactions').getList(1, 5, {
              filter: `user_id="${escapePbFilterValue(buyerUuid)}" && (${refFilter})`,
            })
          ).catch(async () =>
            runAdminPbRequest(adminClient, (c) =>
              c.collection('transactions').getList(1, 5, {
                filter: `user_id="${escapePbFilterValue(buyerUuid)}" && (${legacyRefundKeys
                  .map((k) => `reference="${escapePbFilterValue(k)}"`)
                  .join(' || ')})`,
              })
            )
          );
          existingRefundRows = res?.items || [];
        } else {
          const { data } = await pbDb
            .from('transactions')
            .select('id, reference, status, amount')
            .eq('user_id', buyerUuid)
            .in('reference', legacyRefundKeys)
            .limit(5);
          existingRefundRows = Array.isArray(data) ? data : [];
        }

        const hasPositiveRefund = existingRefundRows.some(
          (r: any) =>
            Number(r?.amount || 0) > 0 &&
            !String(r?.status || '').toLowerCase().includes('fail') &&
            !String(r?.reference || '').toUpperCase().startsWith('REFUND-SELLER-')
        );
        if (hasPositiveRefund) {
          // Ensure order is marked processed & cancelled, then STOP immediately without adding money
          await updateOrderClaimSchemaAdaptive(orderId, {
            refundProcessed: true,
            refund_processed: true,
            status:
              cancelledBy === 'seller'
                ? 'CANCELLED_BY_SELLER'
                : cancelledBy === 'buyer'
                ? 'CANCELLED_BY_BUYER'
                : 'CANCELLED',
            escrow_status: 'refunded',
          }).catch(() => {});
          return {
            success: false,
            alreadyRefunded: true,
            refundedAmount: 0,
            releasedItemsCount: 0,
            message: 'Already Refunded',
          };
        }
      } catch {
        // proceed carefully
      }
    }

    // Refund BUYER exact FULL totalPaid (Product Total + Delivery + Buyer Fee ₦50). Naznet keeps ₦0.
    const refundAmount = isCodOrder ? 0 : resolveOrderTotalPaid(freshOrder);
    const sellerPendingEscrowAmount = isCodOrder ? 0 : resolveOrderEscrowAmount(freshOrder);
    const nowIso = new Date().toISOString();
    const cleanReason =
      String(reason || '').trim() ||
      (cancelledBy === 'buyer'
        ? 'Cancelled by buyer before delivery'
        : cancelledBy === 'seller'
        ? 'Order rejected/cancelled by seller'
        : 'Refunded by admin');

    // Step 4: LOCK ORDER FIRST (refundProcessed = true & status = CANCELLED_BY_*) BEFORE crediting Buyer!
    const updPayload: Record<string, any> = {
      status:
        cancelledBy === 'seller'
          ? 'CANCELLED_BY_SELLER'
          : cancelledBy === 'buyer'
          ? 'CANCELLED_BY_BUYER'
          : 'CANCELLED_BY_ADMIN',
      cancelled_by:
        cancelledBy === 'seller'
          ? resolvedSellerId || 'seller'
          : cancelledBy === 'buyer'
          ? buyerUuid || 'buyer'
          : 'admin',
      cancelled_at: nowIso,
      refunded_at: nowIso,
      escrow_status: isCodOrder
        ? 'cancelled'
        : cancelledBy === 'admin'
        ? 'REFUNDED_BY_ADMIN'
        : 'refunded',
      refundProcessed: true,
      refund_processed: true,
      dispute_reason: cleanReason,
    };
    const updRes = await updateOrderClaimSchemaAdaptive(orderId, updPayload);
    if (updRes.error) {
      return {
        success: false,
        refundedAmount: 0,
        releasedItemsCount: 0,
        message: `Failed to cancel order: ${updRes.error.message}`,
      };
    }

    // Step 5: Sync linked Invoice status to CANCELLED / refunded
    const strippedOrdNum = rawOrdNum.replace(/^INV-/i, '').trim();
    const invNumsToCancel = Array.from(
      new Set(
        [
          rawInvNum,
          rawOrdNum,
          strippedOrdNum ? `INV-${strippedOrdNum}` : '',
          `ORD-${orderId.slice(0, 8).toUpperCase()}`,
          `INV-ORD-${orderId.slice(0, 8).toUpperCase()}`,
          orderId,
        ].filter(Boolean)
      )
    );
    const invUpdateBody = {
      status: 'CANCELLED',
      escrow_status: isCodOrder ? 'cancelled' : 'refunded',
      escrow_claimed: false,
      balance_due: 0,
    };
    const updateInvoicesMatching = async (col: string, values: string[]) => {
      if (values.length === 0) return;
      try {
        const { error: invErr } = await pbDb
          .from('invoices')
          .update(invUpdateBody)
          .in(col, values);
        if (invErr && /\bstatus\b/i.test(String(invErr.message || ''))) {
          await pbDb
            .from('invoices')
            .update({ ...invUpdateBody, status: 'cancelled' })
            .in(col, values);
        }
      } catch {
        // non-blocking
      }
    };
    await Promise.all([
      updateInvoicesMatching('invoice_number', invNumsToCancel),
      updateInvoicesMatching('id', [orderId]),
      updateInvoicesMatching('ref_no', invNumsToCancel),
    ]);

    try {
      if (typeof localStorage !== 'undefined') {
        const key = 'naznet_shop_invoices_fallback_v1';
        const rawLocal = localStorage.getItem(key);
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal);
          if (Array.isArray(parsed)) {
            const matchSet = new Set(invNumsToCancel.map((s) => s.toUpperCase()));
            const nextLocal = parsed.map((inv: any) => {
              const invNo = String(inv?.invoice_number || '').trim().toUpperCase();
              const refNo = String(inv?.ref_no || '').trim().toUpperCase();
              if (
                String(inv?.id || '') === orderId ||
                (invNo && matchSet.has(invNo)) ||
                (refNo && matchSet.has(refNo))
              ) {
                return {
                  ...inv,
                  status: 'CANCELLED',
                  escrow_status: isCodOrder ? 'cancelled' : 'refunded',
                  escrow_claimed: false,
                  escrow_code: null,
                  balance_due: 0,
                };
              }
              return inv;
            });
            localStorage.setItem(key, JSON.stringify(nextLocal));
          }
        }
      }
    } catch {
      // ignore localStorage errors
    }

    const refundTitle =
      cancelledBy === 'seller'
        ? 'Escrow Refund - Seller Cancelled'
        : cancelledBy === 'buyer'
        ? 'Escrow Refund - Buyer Cancelled'
        : 'Escrow Refund - Admin Refund';
    const formattedRefundAmt = `₦${Math.abs(refundAmount).toLocaleString('en-NG')}`;

    // Step 6: Credit BUYER ONCE (single positive escrow_refund credit + exact ledger balance sync)
    // NEVER touch Seller Wallet and NEVER create a Seller debit transaction on cancel!
    if (buyerUuid && isValidUuid(buyerUuid) && refundAmount > 0) {
      // 6a. Mark original buyer debit transaction(s) status -> "Cancelled"
      try {
        const candidateRefs = Array.from(
          new Set([displayOrdCode, ...invNumsToCancel].map((r) => String(r || '').trim()).filter(Boolean))
        );
        if (candidateRefs.length > 0) {
          let buyerTxRows: any[] = [];
          if (isCrossUser && adminClient) {
            const refFilter = candidateRefs
              .map((r) => `reference="${escapePbFilterValue(r)}"`)
              .join(' || ');
            const res = await runAdminPbRequest(adminClient, (c) =>
              c.collection('transactions').getList(1, 20, {
                filter: `user_id="${escapePbFilterValue(buyerUuid)}" && (${refFilter})`,
              })
            );
            buyerTxRows = res?.items || [];
          } else {
            const { data } = await pbDb
              .from('transactions')
              .select('id, reference, type, status')
              .eq('user_id', buyerUuid)
              .in('reference', candidateRefs);
            buyerTxRows = Array.isArray(data) ? data : [];
          }
          for (const txRow of buyerTxRows) {
            const refUpper = String(txRow?.reference || '').toUpperCase();
            const typeLower = String(txRow?.type || '').toLowerCase();
            if (refUpper.startsWith('REFUND-') || typeLower === 'escrow_refund') continue;
            if (isCrossUser && adminClient) {
              await pbAdminUpdateRecord('transactions', String(txRow.id), { status: 'Cancelled' }).catch(
                () => {}
              );
            } else {
              try {
                await pbDb
                  .from('transactions')
                  .update({ status: 'Cancelled' })
                  .eq('id', String(txRow.id));
              } catch {
                // non-blocking
              }
            }
          }
        }
      } catch {
        // non-blocking
      }

      // 6b. Insert ONLY ONE positive buyer refund credit transaction with idempotencyKey = "REFUND-" + orderId
      const buyerRefundDetails = `Refunded ${formattedRefundAmt} from ${resolvedShopName} - Order ${displayOrdCode}`;
      const buyerRefundDescription = `Refunded ${formattedRefundAmt} to Buyer Wallet - Order ${displayOrdCode} Cancelled`;

      await pbInsertTransactionResilient({
        preferAdmin: isCrossUser,
        fallbackType: 'escrow_refund',
        payload: {
          user_id: buyerUuid,
          buyer_id: buyerUuid,
          order_id: orderId,
          user_phone: buyerPhone || null,
          type: 'escrow_refund',
          title: refundTitle,
          service: refundTitle,
          shop_name: resolvedShopName,
          details: buyerRefundDetails,
          description: buyerRefundDescription,
          amount: Math.abs(refundAmount),
          profit: 0,
          provider_cost: 0,
          status: 'Successful',
          reference: idempotencyKey,
          idempotency_key: idempotencyKey,
          created_at: nowIso,
        },
      });

      // 6c. Recalculate Buyer's exact wallet balance from transactions (single source of truth — prevents double-crediting!)
      let buyerRow: any = null;
      if (isCrossUser && adminClient) {
        buyerRow = await runAdminPbRequest(adminClient, (c) =>
          c.collection('users').getOne(buyerUuid)
        ).catch(() => null);
      } else {
        buyerRow = await pbFetchUserRecord(buyerUuid).catch(() => null);
      }
      const prevEscrowHeld = Math.max(0, Number(buyerRow?.escrow_held ?? 0) || 0);
      const nextEscrowHeld = Math.max(0, prevEscrowHeld - refundAmount);
      const exactBuyerBalance = await fetchUserCalculatedBalance(buyerUuid);

      let userUpdated = false;
      if (isCrossUser && adminClient) {
        const admUpd = await pbAdminUpdateRecord('users', buyerUuid, {
          wallet_balance: exactBuyerBalance,
          escrow_held: nextEscrowHeld,
        });
        userUpdated = admUpd.ok;
      }
      if (!userUpdated) {
        await pbPatchUserRecordResilient(buyerUuid, {
          wallet_balance: exactBuyerBalance,
          escrow_held: nextEscrowHeld,
        }).catch(() => {});
      }

      if (buyerPhone) updateUserBalance(buyerPhone, exactBuyerBalance);
      updateUserBalance(buyerUuid, exactBuyerBalance);
    }

    // Step 7: Decrement shop's `pending_escrow` display counter ONLY (NEVER touches Seller Wallet!)
    const targetShopId = String(freshOrder.shop_id || firstIt?.shop_id || '').trim();
    if (targetShopId && isValidUuid(targetShopId) && sellerPendingEscrowAmount > 0) {
      try {
        const { data: shopRow } = await pbDb
          .from('shops')
          .select('*')
          .eq('id', targetShopId)
          .maybeSingle();
        if (shopRow) {
          const prevPending = safeAmount(shopRow.pending_escrow ?? shopRow.pending_balance, 0);
          const nextPending = Math.max(0, prevPending - sellerPendingEscrowAmount);
          await updateShopRowSchemaAdaptive(targetShopId, {
            pending_escrow: nextPending,
            pending_balance: nextPending,
          });
        }
      } catch {
        // non-blocking
      }
    }

    const orderItems: SaleStockLineItem[] =
      Array.isArray(freshOrder.items) && freshOrder.items.length > 0
        ? freshOrder.items.map((it: any) => ({
            productId: it?.productId ?? it?.product_id ?? it?.id ?? null,
            name: it?.name || it?.product_name || freshOrder.product_name || null,
            qty: Number(it?.qty ?? it?.quantity ?? 1) || 1,
          }))
        : [
            {
              productId: freshOrder.product_id ?? null,
              name: freshOrder.product_name || null,
              qty: Number(freshOrder.quantity ?? 1) || 1,
            },
          ];

    const releaseRes = await releaseReservedStockForCancelledOrder({
      shopId: targetShopId && isValidUuid(targetShopId) ? targetShopId : null,
      reference: displayOrdCode,
      altReferences: [orderId, rawOrdNum, rawInvNum, firstIt?.reference],
      referenceType: rawInvNum ? 'invoice' : 'order',
      items: orderItems,
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
      window.dispatchEvent(new CustomEvent('naznet_invoice_updated'));
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
    }

    const successMsg =
      cancelledBy === 'seller'
        ? refundAmount > 0
          ? `Order cancelled. ₦${refundAmount.toLocaleString('en-NG')} refunded to Buyer.`
          : 'Order cancelled. Stock released.'
        : `Order #${displayOrdCode} cancelled. ₦${refundAmount.toLocaleString('en-NG')} refunded & reserved stock released ✓`;

    return {
      success: true,
      refundedAmount: refundAmount,
      releasedItemsCount: releaseRes.releasedCount,
      message: successMsg,
    };
  } finally {
    inFlightCancelOrderIds.delete(orderId);
  }
}

export const cancelEscrowOrderAndReleaseStockAtomic = refundEscrow;
