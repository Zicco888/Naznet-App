import { pbDb as supabase } from './pocketbaseClient';
import type { MarketOrder, MarketOrderItem } from '../utils/marketStorage';
import type { NaznetUserV3 } from '../utils/userStorage';
import type { DeliveryStage, OrderTransportMetadata } from './naznetTransport';
import { normalizeDeliveryOption } from './deliverySettings';
import {
  resolveRecordBuyerFee,
  resolveRecordNaznetTransactionEarnings,
  resolveRecordSellerFee,
} from './transactionCharges';

export const ORDERS_PRIVACY_MIGRATION_SQL = `-- 1. Add missing columns to public.orders & admin flag on public.users
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS buyer_id UUID;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS seller_id UUID;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS shop_id UUID;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS buyer_phone TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS quantity INTEGER DEFAULT 1;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS unit_price NUMERIC DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS total_amount NUMERIC DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS escrow_amount NUMERIC DEFAULT 0;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS escrow_secret_key TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS product_name TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS product_image TEXT;

UPDATE public.orders SET buyer_id = customer_id WHERE buyer_id IS NULL AND customer_id IS NOT NULL;
UPDATE public.orders SET user_id = customer_id WHERE user_id IS NULL AND customer_id IS NOT NULL;
UPDATE public.orders SET seller_id = merchant_id WHERE seller_id IS NULL AND merchant_id IS NOT NULL;
UPDATE public.orders SET escrow_secret_key = secret_key WHERE escrow_secret_key IS NULL AND secret_key IS NOT NULL;
UPDATE public.orders SET total_amount = total WHERE COALESCE(total_amount, 0) = 0 AND COALESCE(total, 0) > 0;
UPDATE public.orders SET escrow_amount = total WHERE COALESCE(escrow_amount, 0) = 0 AND COALESCE(total, 0) > 0;

-- 2. Enable RLS + strict Buyer / Seller / Admin isolation
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read orders" ON public.orders;
DROP POLICY IF EXISTS "Allow all" ON public.orders;
DROP POLICY IF EXISTS "allow all" ON public.orders;
DROP POLICY IF EXISTS "Buyer sees own orders" ON public.orders;
DROP POLICY IF EXISTS "Seller sees own sales" ON public.orders;
DROP POLICY IF EXISTS "Admin sees all orders" ON public.orders;
DROP POLICY IF EXISTS "Buyer creates order" ON public.orders;
DROP POLICY IF EXISTS "Buyer Seller update own" ON public.orders;
DROP POLICY IF EXISTS "Admin updates orders" ON public.orders;

CREATE POLICY "Buyer sees own orders" ON public.orders
  FOR SELECT
  USING (auth.uid() = buyer_id OR auth.uid() = user_id OR auth.uid() = customer_id);

CREATE POLICY "Seller sees own sales" ON public.orders
  FOR SELECT
  USING (auth.uid() = seller_id OR auth.uid() = merchant_id);

CREATE POLICY "Admin sees all orders" ON public.orders
  FOR SELECT
  USING (
    auth.role() = 'service_role'
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND (u.is_admin = true OR LOWER(COALESCE(u.role, '')) = 'admin')
    )
  );

CREATE POLICY "Buyer creates order" ON public.orders
  FOR INSERT
  WITH CHECK (auth.uid() = buyer_id OR auth.uid() = user_id OR auth.uid() = customer_id);

CREATE POLICY "Buyer Seller update own" ON public.orders
  FOR UPDATE
  USING (
    auth.uid() = buyer_id
    OR auth.uid() = seller_id
    OR auth.uid() = user_id
    OR auth.uid() = customer_id
    OR auth.uid() = merchant_id
  );

CREATE POLICY "Admin updates orders" ON public.orders
  FOR UPDATE
  USING (
    auth.role() = 'service_role'
    OR EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = auth.uid()
        AND (u.is_admin = true OR LOWER(COALESCE(u.role, '')) = 'admin')
    )
  );

-- 3. Prevent self-purchase at database level (buyer_id <> seller_id)
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS no_self_purchase;
ALTER TABLE public.orders
  ADD CONSTRAINT no_self_purchase
  CHECK (buyer_id IS NULL OR seller_id IS NULL OR buyer_id <> seller_id) NOT VALID;

NOTIFY pgrst, 'reload schema';`;

export const UUID_REGEX = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i;

export function isValidUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export const SELF_PURCHASE_ERROR_CODE = 'SELF_PURCHASE_BLOCKED';
export const SELF_PURCHASE_TOAST_MESSAGE =
  'Baka iya sayen kaya a shagonka - You cannot buy from your own shop';
export const SELF_INVOICE_ERROR_MESSAGE =
  'Baka iya yi wa kanka Invoice - You cannot create an Invoice for yourself';

/**
 * Normalize phone numbers so 08167054147, +2348167054147, 234 816 705 4147 match reliably.
 */
export function normalizePhoneDigits(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function isSamePhone(a?: string | null, b?: string | null): boolean {
  const na = normalizePhoneDigits(a);
  const nb = normalizePhoneDigits(b);
  return Boolean(na && nb && na.length >= 10 && na === nb);
}

/**
 * Detects whether a database/order row is a self-order (seller bought from their own shop).
 */
export function isSelfOrderRow(
  order: any,
  shopOwnerId?: string | null,
  shopOwnerPhone?: string | null
): boolean {
  if (!order) return false;
  const firstItem = Array.isArray(order.items) && order.items.length > 0 ? order.items[0] : null;
  const buyerId = String(
    order.buyer_id || order.user_id || order.customer_id || firstItem?.buyer_id || ''
  ).trim();
  const sellerIds = [
    order.seller_id,
    order.merchant_id,
    firstItem?.seller_id,
    shopOwnerId,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  if (buyerId && sellerIds.some((sid) => sid === buyerId)) {
    return true;
  }

  const buyerPhone =
    order.buyer_phone || order.customer_phone || firstItem?.buyer_phone || '';
  if (shopOwnerPhone && buyerPhone && isSamePhone(buyerPhone, shopOwnerPhone)) {
    return true;
  }

  return false;
}

export function isSelfPurchaseDbConstraintError(err: any): boolean {
  const msg = String(err?.message || err?.details || err || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    msg.includes('self_purchase_blocked') ||
    msg.includes('no_self_purchase') ||
    msg.includes('no_self_invoice') ||
    (code === '23514' && (msg.includes('self') || msg.includes('buyer_id')))
  );
}

/**
 * Safe numeric quantity helper — NEVER returns NaN or <= 0.
 */
export function safeQuantity(val: unknown, fallback = 1): number {
  if (val === null || val === undefined || val === '') return fallback;
  const cleaned = typeof val === 'string' ? val.replace(/[^\d.-]/g, '') : val;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

/**
 * Safe numeric currency/price helper — NEVER returns NaN or negative.
 */
export function safeAmount(val: unknown, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const cleaned = typeof val === 'string' ? val.replace(/[^\d.-]/g, '') : val;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

const VTU_ITEM_TYPES = new Set([
  'data',
  'airtime',
  'electricity',
  'water',
  'exam',
  'cable',
  'transfer',
  'bank_transfer',
  'deposit',
  'fund_wallet',
  'referral_bonus',
  'shop_withdraw',
  'shop_withdraw_credit',
]);

/**
 * Distinguish real Naznet Market Escrow orders from VTU data/airtime/electricity rows
 * stored in the shared `orders` table.
 */
export function isMarketEscrowOrderRow(row: any): boolean {
  if (!row || typeof row !== 'object') return false;
  const items = Array.isArray(row.items) ? row.items : [];
  const first = items[0];

  const hasMarketKey = Boolean(row.escrow_secret_key || row.secret_key || first?.secret_key);
  const hasMerchantLink = Boolean(
    row.seller_id ||
      row.merchant_id ||
      row.shop_id ||
      first?.shop_id ||
      first?.seller_id ||
      first?.product_id ||
      first?.productId
  );

  if (hasMarketKey || hasMerchantLink) return true;

  if (first && first.type && VTU_ITEM_TYPES.has(String(first.type).toLowerCase())) {
    return false;
  }

  const storeLower = String(row.store_name || '').toLowerCase();
  if (
    storeLower.includes('mtn ') ||
    storeLower.includes('airtel ') ||
    storeLower.includes('glo ') ||
    storeLower.includes('9mobile ') ||
    storeLower.includes('airtime') ||
    storeLower.includes('electricity') ||
    storeLower.includes('aedc') ||
    storeLower.includes('water') ||
    storeLower.includes('waec') ||
    storeLower.includes('jamb')
  ) {
    return false;
  }

  return Boolean(row.product_name || items.length > 0);
}

/**
 * Remember columns that are missing from `public.orders` during this session
 * without ever issuing an unfiltered `select('*')` probe.
 */
const knownMissingOrderCols = new Set<string>();

export function extractMissingOrderColumnName(msg?: string | null): string | null {
  if (!msg) return null;
  const patterns = [
    /Could not find the '([^']+)' column/i,
    /column ["']?([a-zA-Z0-9_]+)["']? (?:of relation ["']?orders["']? )?does not exist/i,
    /orders\.([a-zA-Z0-9_]+) does not exist/i,
  ];
  for (const re of patterns) {
    const m = msg.match(re);
    if (m && m[1]) return m[1];
  }
  return null;
}

export async function insertOrderSchemaAdaptive(
  rawPayload: Record<string, any>
): Promise<{ data: any; error: any; missingColumns: string[] }> {
  const missingColumns: string[] = [];
  const payload = { ...rawPayload };
  // Never pass manual `id` to PocketBase `orders` — let PocketBase auto-generate its 15-char id
  delete payload.id;

  // BACKEND / DB BYPASS GUARD: FIRST LINE — block self-purchase before any insert
  const buyerId = String(payload.buyer_id || payload.user_id || payload.customer_id || '').trim();
  const sellerId = String(payload.seller_id || payload.merchant_id || '').trim();
  if (buyerId && sellerId && buyerId === sellerId) {
    return {
      data: null,
      error: {
        code: SELF_PURCHASE_ERROR_CODE,
        message: SELF_PURCHASE_TOAST_MESSAGE,
      },
      missingColumns,
    };
  }
  if (buyerId && payload.shop_id && isValidUuid(String(payload.shop_id))) {
    try {
      const { data: shopRow } = await supabase
        .from('shops')
        .select('owner_id, phone')
        .eq('id', String(payload.shop_id))
        .maybeSingle();
      if (
        shopRow &&
        ((shopRow.owner_id && String(shopRow.owner_id).trim() === buyerId) ||
          (shopRow.phone && payload.buyer_phone && isSamePhone(shopRow.phone, payload.buyer_phone)))
      ) {
        return {
          data: null,
          error: {
            code: SELF_PURCHASE_ERROR_CODE,
            message: SELF_PURCHASE_TOAST_MESSAGE,
          },
          missingColumns,
        };
      }
    } catch {
      // ignore lookup warning; continue safely
    }
  }

  for (const col of knownMissingOrderCols) {
    if (Object.prototype.hasOwnProperty.call(payload, col)) {
      missingColumns.push(col);
      delete payload[col];
    }
  }

  for (let attempt = 0; attempt < 20; attempt++) {
    const { data, error } = await supabase.from('orders').insert(payload).select().maybeSingle();
    if (!error) {
      return { data, error: null, missingColumns };
    }
    if (isSelfPurchaseDbConstraintError(error)) {
      return {
        data: null,
        error: {
          code: SELF_PURCHASE_ERROR_CODE,
          message: SELF_PURCHASE_TOAST_MESSAGE,
        },
        missingColumns,
      };
    }
    const errMsg = String(error.message || '');
    if (payload.status === 'PENDING ESCROW' && /\bstatus\b/i.test(errMsg)) {
      payload.status = 'pending_escrow';
      continue;
    }
    const missingCol = extractMissingOrderColumnName(errMsg);
    if (missingCol && Object.prototype.hasOwnProperty.call(payload, missingCol)) {
      knownMissingOrderCols.add(missingCol);
      if (!missingColumns.includes(missingCol)) missingColumns.push(missingCol);
      delete payload[missingCol];
      continue;
    }
    return { data: null, error, missingColumns };
  }

  return {
    data: null,
    error: { message: 'Order insert exceeded schema adaptation attempts' },
    missingColumns,
  };
}

export function normalizeOrderItems(row: any): MarketOrderItem[] {
  const rawItems = Array.isArray(row?.items) ? row.items : [];
  const topQty = safeQuantity(row?.quantity ?? row?.qty, 1);
  const topUnit = safeAmount(row?.unit_price, 0);
  const topTotal = safeAmount(row?.escrow_amount ?? row?.total_amount ?? row?.total, 0);

  if (rawItems.length === 0) {
    const itemPrice = topUnit > 0 ? topUnit : topQty > 0 ? Math.round(topTotal / topQty) : topTotal;
    return [
      {
        productId: row?.product_id || row?.id || 'item',
        name: row?.product_name || row?.store_name || 'Market Order Item',
        price: itemPrice,
        quantity: topQty,
        image: row?.product_image || '',
        merchantId: row?.shop_id || row?.merchant_id || row?.seller_id || undefined,
        merchantShopName: row?.store_name || undefined,
      },
    ];
  }

  return rawItems.map((it: any) => {
    const qty = safeQuantity(it?.quantity ?? it?.qty ?? row?.quantity, 1);
    const rawLineAmount = safeAmount(it?.amount ?? it?.total, 0);
    const rawUnit = safeAmount(it?.price ?? it?.unit_price ?? row?.unit_price, 0);
    const unitPrice =
      rawUnit > 0
        ? rawUnit
        : rawLineAmount > 0
        ? Math.round(rawLineAmount / qty)
        : rawItems.length === 1 && topTotal > 0
        ? Math.round(topTotal / qty)
        : 0;

    return {
      productId: it?.product_id ?? it?.productId ?? row?.id ?? 'item',
      name: it?.name || it?.product_name || it?.title || it?.plan || row?.product_name || 'Market Product',
      price: unitPrice,
      quantity: qty,
      image: it?.image || row?.product_image || '',
      category: it?.category,
      variation: it?.variation,
      merchantId: it?.shop_id || it?.merchantId || row?.shop_id || row?.merchant_id,
      merchantShopName: it?.shop_name || it?.merchantShopName || row?.store_name,
    };
  });
}

export function mapSupabaseRowToMarketOrder(row: any): MarketOrder {
  const items = normalizeOrderItems(row);
  const firstIt = Array.isArray(row?.items) && row.items.length > 0 ? row.items[0] : null;
  const computedItemsTotal = items.reduce(
    (sum, it) => sum + safeAmount(it.price, 0) * safeQuantity(it.quantity, 1),
    0
  );
  const resolvedTotal =
    safeAmount(row?.total_amount ?? row?.escrow_amount ?? row?.total, 0) || computedItemsTotal;

  const rawStatus = String(row?.status || 'pending').trim().toLowerCase();
  const rawEscrow = String(row?.escrow_status || '').trim().toLowerCase();
  const isClaimedOrDelivered =
    rawStatus === 'claimed' ||
    rawStatus === 'delivered' ||
    rawStatus === 'completed' ||
    rawEscrow === 'completed' ||
    rawEscrow === 'released' ||
    rawEscrow === 'released_by_admin' ||
    rawEscrow.startsWith('released') ||
    row?.escrow_claimed === true ||
    row?.is_claimed === true;

  const isCancelledStatus =
    !isClaimedOrDelivered &&
    (rawStatus === 'cancelled' ||
      rawStatus === 'canceled' ||
      rawStatus.startsWith('cancelled') ||
      rawStatus.startsWith('canceled') ||
      rawStatus === 'refunded' ||
      rawStatus.startsWith('refunded') ||
      rawEscrow === 'refunded' ||
      rawEscrow === 'refunded_by_admin' ||
      rawEscrow.startsWith('refunded') ||
      rawEscrow === 'cancelled' ||
      rawEscrow.startsWith('cancelled') ||
      row?.refundProcessed === true ||
      row?.refund_processed === true);

  const mappedStatus: MarketOrder['status'] = isClaimedOrDelivered
    ? 'Delivered'
    : isCancelledStatus
    ? 'Cancelled'
    : rawStatus === 'shipped'
    ? 'Shipped'
    : rawStatus === 'approved'
    ? 'Approved'
    : 'Pending';

  const resolvedEscrowStatus: MarketOrder['escrowStatus'] = isClaimedOrDelivered
    ? 'completed'
    : isCancelledStatus
    ? 'cancelled'
    : rawStatus === 'disputed'
    ? 'disputed'
    : 'pending_delivery';

  const buyerUuid = row?.buyer_id || row?.user_id || row?.customer_id || firstIt?.buyer_id || undefined;
  const sellerUuid = row?.seller_id || row?.merchant_id || firstIt?.seller_id || undefined;
  const orderRef = row?.order_number || firstIt?.reference || String(row?.id || '');
  const resolvedQty = safeQuantity(row?.quantity ?? firstIt?.quantity, items[0]?.quantity || 1);
  const resolvedUnitPrice =
    safeAmount(row?.unit_price ?? firstIt?.price, 0) || items[0]?.price || resolvedTotal;

  // Extract Naznet Transport metadata if present on `items[0].transport` or top-level
  const rawTransport = (firstIt?.transport || row?.transport_meta || null) as OrderTransportMetadata | null;
  const resolvedDeliveryFee = safeAmount(
    rawTransport?.delivery_fee ??
      row?.deliveryFee ??
      row?.delivery_fee ??
      firstIt?.deliveryFee ??
      firstIt?.delivery_fee,
    0
  );
  const rawDeliveryOptVal =
    row?.deliveryOption ??
    row?.delivery_option ??
    row?.delivery_type ??
    firstIt?.deliveryOption ??
    firstIt?.delivery_option ??
    rawTransport?.delivery_option;
  const normalizedOpt = normalizeDeliveryOption(rawDeliveryOptVal, resolvedDeliveryFee);
  const resolvedDeliveryOption: MarketOrder['deliveryOption'] =
    rawTransport?.delivery_option === 'delivery'
      ? 'delivery'
      : normalizedOpt === 'naznet_delivery'
      ? String(rawDeliveryOptVal || '').toLowerCase() === 'delivery'
        ? 'delivery'
        : 'naznet_delivery'
      : normalizedOpt;

  let resolvedDeliveryStatus: DeliveryStage | undefined = undefined;
  let hydratedTransport: OrderTransportMetadata | null = null;
  if (rawTransport && typeof rawTransport === 'object') {
    const stageFromDb: DeliveryStage =
      resolvedEscrowStatus === 'completed'
        ? 'completed'
        : resolvedEscrowStatus === 'disputed'
        ? 'disputed'
        : (rawTransport.delivery_status as DeliveryStage) || 'paid_escrow';
    resolvedDeliveryStatus = stageFromDb;
    hydratedTransport = {
      ...rawTransport,
      delivery_option: 'delivery',
      delivery_status: stageFromDb,
    };
  } else if (resolvedDeliveryOption === 'delivery' || resolvedDeliveryOption === 'naznet_delivery') {
    resolvedDeliveryStatus =
      resolvedEscrowStatus === 'completed'
        ? 'completed'
        : resolvedEscrowStatus === 'disputed'
        ? 'disputed'
        : 'paid_escrow';
  }

  const resolvedBuyerFee = resolveRecordBuyerFee(row);
  const resolvedSellerFee = resolveRecordSellerFee(row);
  const resolvedNaznetEarnings = resolveRecordNaznetTransactionEarnings(row);

  const resolvedSubtotal =
    safeAmount(hydratedTransport?.product_subtotal, 0) ||
    computedItemsTotal ||
    Math.max(0, resolvedTotal - resolvedDeliveryFee - resolvedBuyerFee);

  const effectiveStatus: MarketOrder['status'] =
    resolvedDeliveryStatus === 'rider_picked_up' || resolvedDeliveryStatus === 'on_the_way'
      ? 'Shipped'
      : mappedStatus;

  return {
    id: orderRef,
    dbOrderId: String(row?.id || ''),
    buyerId: buyerUuid ? String(buyerUuid) : undefined,
    userId: row?.user_id ? String(row.user_id) : buyerUuid ? String(buyerUuid) : undefined,
    sellerId: sellerUuid ? String(sellerUuid) : undefined,
    shopId: row?.shop_id || firstIt?.shop_id ? String(row?.shop_id || firstIt?.shop_id) : undefined,
    customerId: buyerUuid ? String(buyerUuid) : undefined,
    customerUserId: buyerUuid ? String(buyerUuid) : undefined,
    customerName: firstIt?.buyer_name || row?.customer_name || row?.buyer_name || 'Customer',
    customerPhone: row?.buyer_phone || firstIt?.buyer_phone || '',
    merchantId: sellerUuid || row?.shop_id || firstIt?.shop_id || 'merchant_store',
    merchantShopName: row?.store_name || firstIt?.shop_name || 'Naznet Verified Store',
    items,
    quantity: resolvedQty,
    unitPrice: resolvedUnitPrice,
    totalAmount: resolvedTotal,
    escrowAmount: resolvedSubtotal,
    subtotal: resolvedSubtotal,
    deliveryFee: resolvedDeliveryFee,
    buyerFee: resolvedBuyerFee,
    sellerFee: resolvedSellerFee,
    naznetEarnings: resolvedNaznetEarnings,
    transportFee: resolvedDeliveryFee,
    total: resolvedTotal,
    deliveryLocation:
      hydratedTransport?.route_label ||
      hydratedTransport?.address?.state ||
      firstIt?.delivery_location ||
      'Store Pickup',
    address: {
      fullName: firstIt?.buyer_name || row?.customer_name || 'Customer',
      phone: hydratedTransport?.address?.phone || row?.buyer_phone || firstIt?.buyer_phone || '',
      state: hydratedTransport?.address?.state || firstIt?.delivery_location || 'State',
      lga: hydratedTransport?.address?.lga || firstIt?.lga || 'LGA',
      areaStreet: hydratedTransport?.address?.areaStreet || '',
      houseNumber: hydratedTransport?.address?.houseNumber || '',
      fullAddress:
        hydratedTransport?.address?.fullFormatted ||
        firstIt?.delivery_address ||
        'Store Pickup Counter',
      landmark: hydratedTransport?.address?.landmark || firstIt?.landmark || '',
    },
    deliveryOption: resolvedDeliveryOption,
    riderInfo: row?.rider_info || row?.riderInfo || firstIt?.rider_info || null,
    deliveryStatus: resolvedDeliveryStatus,
    transport: hydratedTransport,
    trackingNumber: hydratedTransport?.rider?.trackingCode || row?.tracking_code || undefined,
    paymentMethod: 'wallet',
    status: effectiveStatus,
    escrowStatus: resolvedEscrowStatus,
    disputeReason: hydratedTransport?.dispute_reason || row?.dispute_reason || undefined,
    fundsReleased: resolvedEscrowStatus === 'completed',
    secretKey:
      row?.escrow_code || row?.escrow_secret_key || row?.secret_key || firstIt?.secret_key || undefined,
    trackingTimeline: [
      {
        status: 'Ordered',
        date: new Date(row?.created_at || Date.now()).toLocaleDateString('en-NG'),
        note: `Escrow secured (₦${resolvedTotal.toLocaleString('en-NG')})`,
        completed: true,
      },
      {
        status: 'Packed',
        date: resolvedEscrowStatus === 'completed' ? 'Verified' : 'Processing',
        note: `Order sent to ${row?.store_name || firstIt?.shop_name || 'Vendor'}`,
        completed: true,
      },
      {
        status: 'Delivered',
        date: resolvedEscrowStatus === 'completed' ? 'Released' : 'Awaiting Confirmation',
        note:
          resolvedEscrowStatus === 'completed'
            ? 'Buyer confirmed delivery and Escrow funds released'
            : 'Buyer inspects item and confirms delivery to release Escrow',
        completed: resolvedEscrowStatus === 'completed',
      },
    ],
    date: new Date(row?.created_at || Date.now()).toLocaleDateString('en-NG'),
    createdAt: row?.created_at || new Date().toISOString(),
  };
}

/**
 * Strict role ownership helpers:
 * Never rely on generic name matching. Match strictly by UUID!
 */
export function isOrderBuyer(order: MarketOrder, currentUserId?: string | null): boolean {
  if (!order || !currentUserId) return false;
  const uid = String(currentUserId).trim();
  if (!uid || uid === 'guest') return false;
  return (
    String(order.buyerId || '') === uid ||
    String(order.userId || '') === uid ||
    String(order.customerId || '') === uid ||
    String(order.customerUserId || '') === uid
  );
}

export function isOrderSeller(
  order: MarketOrder,
  currentUserId?: string | null,
  merchantShopId?: string | null
): boolean {
  if (!order || !currentUserId) return false;
  const uid = String(currentUserId).trim();
  if (!uid || uid === 'guest') return false;
  return (
    String(order.sellerId || '') === uid ||
    String(order.merchantId || '') === uid ||
    Boolean(merchantShopId && String(order.shopId || '') === String(merchantShopId)) ||
    Boolean(merchantShopId && String(order.merchantId || '') === String(merchantShopId))
  );
}

function deduplicateOrderRows(rows: any[]): any[] {
  const map = new Map<string, any>();
  for (const row of rows) {
    if (row && row.id) {
      map.set(String(row.id), row);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b?.created_at || 0).getTime() - new Date(a?.created_at || 0).getTime()
  );
}

/**
 * Fetch raw BUYER rows from Supabase `orders` strictly filtered by `buyer_id = uid`
 * (plus scoped legacy `customer_id = uid` rows when pre-migration).
 * NEVER executes an unfiltered `select('*')`.
 */
const ORDER_LIST_BASE_COLUMNS = [
  'id',
  'order_number',
  'invoice_number',
  'buyer_id',
  'customer_id',
  'seller_id',
  'merchant_id',
  'shop_id',
  'store_name',
  'buyer_name',
  'buyer_phone',
  'product_id',
  'product_name',
  'quantity',
  'amount',
  'total_amount',
  'status',
  'escrow_status',
  'escrow_code',
  'escrow_secret_key',
  'secret_key',
  'escrow_claimed_at',
  'escrow_released_amount',
  'delivery_address',
  'delivery_fee',
  'items',
  'dispute_reason',
  'created_at',
];

function buildActiveOrderSelectColumns(): string {
  return ORDER_LIST_BASE_COLUMNS.filter((c) => !knownMissingOrderCols.has(c)).join(', ');
}

async function runAdaptiveOrderListSelect(
  buildFilter: (cols: string) => any
): Promise<{ data: any[] | null; error: any }> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const cols = buildActiveOrderSelectColumns();
    const res = await buildFilter(cols);
    if (!res.error) return res;
    const missing = extractMissingOrderColumnName(res.error?.message);
    if (missing && ORDER_LIST_BASE_COLUMNS.includes(missing) && !knownMissingOrderCols.has(missing)) {
      knownMissingOrderCols.add(missing);
      continue;
    }
    return res;
  }
  return buildFilter('id, buyer_id, customer_id, seller_id, merchant_id, shop_id, amount, total_amount, status, items, created_at');
}

export async function fetchRawBuyerOrderRowsFromSupabase(
  userId?: string | null,
  limit = 20
): Promise<any[]> {
  if (!userId || !isValidUuid(userId)) {
    return [];
  }

  const uid = String(userId).trim();
  const safeLimit = Math.max(1, limit);

  if (!knownMissingOrderCols.has('buyer_id')) {
    const { data: buyerRows, error: buyerErr } = await runAdaptiveOrderListSelect((cols) =>
      supabase
        .from('orders')
        .select(cols)
        .eq('buyer_id', uid)
        .order('created_at', { ascending: false })
        .range(0, safeLimit - 1)
    );

    if (!buyerErr && Array.isArray(buyerRows)) {
      // Also merge pre-migration rows owned strictly by this customer where buyer_id is null
      const { data: legacyRows } = !knownMissingOrderCols.has('customer_id')
        ? await runAdaptiveOrderListSelect((cols) =>
            supabase
              .from('orders')
              .select(cols)
              .eq('customer_id', uid)
              .is('buyer_id', null)
              .order('created_at', { ascending: false })
              .range(0, safeLimit - 1)
          )
        : { data: [] };

      return deduplicateOrderRows([
        ...buyerRows,
        ...(Array.isArray(legacyRows) ? legacyRows : []),
      ]);
    }

    const missing = extractMissingOrderColumnName(buyerErr?.message);
    if (missing === 'buyer_id') {
      knownMissingOrderCols.add('buyer_id');
    }
  }

  // Legacy fallback strictly filtered by customer_id = uid (when buyer_id column is not yet added)
  const { data: fallbackData } = await runAdaptiveOrderListSelect((cols) =>
    supabase
      .from('orders')
      .select(cols)
      .eq('customer_id', uid)
      .order('created_at', { ascending: false })
      .range(0, safeLimit - 1)
  );

  return deduplicateOrderRows(Array.isArray(fallbackData) ? fallbackData : []);
}

/**
 * Fetch raw SELLER rows from Supabase `orders` strictly filtered by `seller_id = uid`
 * (plus scoped legacy `merchant_id = uid` / `shop_id = shopId` rows).
 * NEVER executes `select('*')`.
 */
export async function fetchRawSellerOrderRowsFromSupabase(
  userId?: string | null,
  shopId?: string | null,
  limit = 20
): Promise<any[]> {
  if (!userId || !isValidUuid(userId)) {
    return [];
  }

  const uid = String(userId).trim();
  const safeLimit = Math.max(1, limit);
  const validShopId = shopId && isValidUuid(shopId) ? String(shopId).trim() : null;
  const collected: any[] = [];

  if (!knownMissingOrderCols.has('seller_id')) {
    const { data: sellerRows, error: sellerErr } = await runAdaptiveOrderListSelect((cols) =>
      supabase
        .from('orders')
        .select(cols)
        .eq('seller_id', uid)
        .order('created_at', { ascending: false })
        .range(0, safeLimit - 1)
    );

    if (!sellerErr && Array.isArray(sellerRows)) {
      collected.push(...sellerRows);

      // Merge pre-migration rows for this merchant where seller_id is null
      if (!knownMissingOrderCols.has('merchant_id')) {
        const { data: legacyMerchRows } = await runAdaptiveOrderListSelect((cols) =>
          supabase
            .from('orders')
            .select(cols)
            .eq('merchant_id', uid)
            .is('seller_id', null)
            .order('created_at', { ascending: false })
            .range(0, safeLimit - 1)
        );
        if (Array.isArray(legacyMerchRows)) {
          collected.push(...legacyMerchRows);
        }
      }

      if (validShopId && !knownMissingOrderCols.has('shop_id')) {
        const { data: shopRows, error: shopErr } = await runAdaptiveOrderListSelect((cols) =>
          supabase
            .from('orders')
            .select(cols)
            .eq('shop_id', validShopId)
            .order('created_at', { ascending: false })
            .range(0, safeLimit - 1)
        );
        if (!shopErr && Array.isArray(shopRows)) {
          collected.push(...shopRows);
        } else {
          const missingShop = extractMissingOrderColumnName(shopErr?.message);
          if (missingShop === 'shop_id') knownMissingOrderCols.add('shop_id');
        }
      }

      return deduplicateOrderRows(collected);
    }

    const missing = extractMissingOrderColumnName(sellerErr?.message);
    if (missing === 'seller_id') {
      knownMissingOrderCols.add('seller_id');
    }
  }

  // Legacy fallback strictly filtered by merchant_id = uid
  if (!knownMissingOrderCols.has('merchant_id')) {
    const { data: fallbackData } = await runAdaptiveOrderListSelect((cols) =>
      supabase
        .from('orders')
        .select(cols)
        .eq('merchant_id', uid)
        .order('created_at', { ascending: false })
        .range(0, safeLimit - 1)
    );

    if (Array.isArray(fallbackData)) {
      collected.push(...fallbackData);
    }
  }

  if (validShopId && !knownMissingOrderCols.has('shop_id')) {
    const { data: shopRows, error: shopErr } = await runAdaptiveOrderListSelect((cols) =>
      supabase
        .from('orders')
        .select(cols)
        .eq('shop_id', validShopId)
        .order('created_at', { ascending: false })
        .range(0, safeLimit - 1)
    );
    if (!shopErr && Array.isArray(shopRows)) {
      collected.push(...shopRows);
    } else {
      const missingShop = extractMissingOrderColumnName(shopErr?.message);
      if (missingShop === 'shop_id') knownMissingOrderCols.add('shop_id');
    }
  }

  return deduplicateOrderRows(collected);
}

/**
 * Fetch BUYER orders ONLY for the currently logged-in user.
 * NEVER issues an unfiltered `select('*')`.
 * Returns [] if not logged in.
 */
export async function fetchBuyerOrdersFromSupabase(userId?: string | null): Promise<MarketOrder[]> {
  if (!userId || !isValidUuid(userId)) {
    return [];
  }

  const uid = String(userId).trim();
  const rows = await fetchRawBuyerOrderRowsFromSupabase(uid);

  return rows
    .filter((row) => {
      if (!isMarketEscrowOrderRow(row)) return false;
      const rowBuyer = row.buyer_id || row.user_id || row.customer_id;
      return String(rowBuyer || '') === uid;
    })
    .map(mapSupabaseRowToMarketOrder);
}

/**
 * Fetch SELLER sales orders ONLY for the currently logged-in seller.
 * Strips `secretKey` in seller view so ONLY the buyer can view the Secret Key.
 * NEVER issues an unfiltered `select('*')`.
 */
export async function fetchSellerSalesFromSupabase(
  userId?: string | null,
  shopId?: string | null
): Promise<MarketOrder[]> {
  if (!userId || !isValidUuid(userId)) {
    return [];
  }

  const uid = String(userId).trim();
  const rows = await fetchRawSellerOrderRowsFromSupabase(uid, shopId);

  return rows
    .filter((row) => {
      if (!isMarketEscrowOrderRow(row)) return false;
      const matchesSeller =
        String(row.seller_id || '') === uid ||
        String(row.merchant_id || '') === uid ||
        Boolean(shopId && String(row.shop_id || '') === String(shopId));
      return matchesSeller;
    })
    .map((row) => {
      const mapped = mapSupabaseRowToMarketOrder(row);
      // Privacy safeguard: seller view NEVER exposes buyer's secret key
      return { ...mapped, secretKey: undefined };
    });
}

const SEEDED_DEMO_ORDER_IDS = new Set(['NM-47224', 'NM-47225', 'NM-94812']);

/**
 * Migrate any genuine old `localStorage` orders (that lack `buyer_id`)
 * to Supabase on login, assigning `buyer_id = currentUser.id`, then
 * clear `localStorage` (`naznet_market_orders`) so duplicates or cross-user leaks never occur.
 */
export async function migrateLocalStorageOrdersToSupabase(
  currentUser?: Partial<NaznetUserV3> & { id?: string | number; phone?: string; phoneNumber?: string } | null
): Promise<number> {
  if (typeof localStorage === 'undefined' || !currentUser?.id || !isValidUuid(String(currentUser.id))) {
    return 0;
  }

  const uid = String(currentUser.id).trim();
  const cleanUserPhone = String(currentUser.phone || currentUser.phoneNumber || '').replace(/\D/g, '');
  let raw = '';
  try {
    raw = localStorage.getItem('naznet_market_orders') || '';
  } catch {
    return 0;
  }

  if (!raw) return 0;

  let localOrders: any[] = [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) localOrders = parsed;
  } catch {
    localStorage.removeItem('naznet_market_orders');
    return 0;
  }

  if (localOrders.length === 0) {
    localStorage.removeItem('naznet_market_orders');
    return 0;
  }

  // Fetch user's existing orders so we never duplicate already-migrated orders
  const existingUserOrders = await fetchBuyerOrdersFromSupabase(uid);
  const existingRefs = new Set(
    existingUserOrders.flatMap((o) => [String(o.id), String(o.dbOrderId || '')]).filter(Boolean)
  );

  let migratedCount = 0;

  for (const ord of localOrders) {
    const ordId = String(ord?.id || '').trim();
    if (!ordId || SEEDED_DEMO_ORDER_IDS.has(ordId) || existingRefs.has(ordId)) {
      continue;
    }

    // Only migrate orders belonging to this user or unowned pre-migration local orders
    const ordPhone = String(ord?.customerPhone || '').replace(/\D/g, '');
    const ordCustId = String(ord?.customerId || ord?.customerUserId || '').trim();
    const belongsToOtherPhone =
      cleanUserPhone &&
      ordPhone &&
      ordPhone !== cleanUserPhone &&
      !cleanUserPhone.endsWith(ordPhone.slice(-10)) &&
      !ordPhone.endsWith(cleanUserPhone.slice(-10));
    const belongsToOtherUuid = isValidUuid(ordCustId) && ordCustId !== uid;

    if (belongsToOtherPhone || belongsToOtherUuid) {
      continue;
    }

    const items = normalizeOrderItems(ord);
    const qty = safeQuantity(ord?.quantity ?? items[0]?.quantity, 1);
    const unitPrice = safeAmount(ord?.unitPrice ?? items[0]?.price, 0);
    const totalVal = safeAmount(ord?.total ?? ord?.totalAmount ?? ord?.escrowAmount, unitPrice * qty);
    const sellerUuid = isValidUuid(ord?.sellerId || ord?.merchantId)
      ? String(ord.sellerId || ord.merchantId)
      : null;
    const shopUuid = isValidUuid(ord?.shopId || ord?.merchantId)
      ? String(ord.shopId || ord.merchantId)
      : null;

    const displayOrderNumber =
      ordId && !isValidUuid(ordId)
        ? ordId
        : `NZ-${Math.floor(100000 + Math.random() * 900000)}`;

    const itemsPayload = items.map((it) => ({
      product_id: it.productId,
      name: it.name,
      product_name: it.name,
      price: safeAmount(it.price, 0),
      quantity: safeQuantity(it.quantity, 1),
      image: it.image || '',
      category: it.category,
      variation: it.variation,
      shop_id: shopUuid || it.merchantId,
      shop_name: it.merchantShopName || ord.merchantShopName,
      seller_id: sellerUuid,
      buyer_id: uid,
      buyer_name: ord.customerName || 'Customer',
      buyer_phone: ord.customerPhone || currentUser.phone || currentUser.phoneNumber || '',
      reference: displayOrderNumber,
      delivery_option: ord.deliveryOption || 'pickup',
      delivery_location: ord.deliveryLocation || 'Store Pickup',
      secret_key: ord.secretKey || undefined,
    }));

    const insertRes = await insertOrderSchemaAdaptive({
      order_number: displayOrderNumber,
      buyer_id: uid,
      user_id: uid,
      customer_id: uid,
      seller_id: sellerUuid,
      merchant_id: sellerUuid,
      shop_id: shopUuid,
      buyer_phone: ord.customerPhone || currentUser.phone || currentUser.phoneNumber || null,
      store_name: ord.merchantShopName || 'Naznet Verified Store',
      product_name: items[0]?.name || 'Market Product',
      product_image: items[0]?.image || null,
      quantity: qty,
      unit_price: unitPrice,
      total: totalVal,
      total_amount: totalVal,
      escrow_amount: totalVal,
      secret_key: ord.secretKey || null,
      escrow_secret_key: ord.secretKey || null,
      status: String(ord.status || 'pending').toLowerCase(),
      items: itemsPayload,
      created_at: ord.createdAt || new Date().toISOString(),
    });

    if (!insertRes.error) {
      migratedCount += 1;
    }
  }

  // Delete localStorage orders after migration so cross-user leaks and duplicates never happen
  try {
    localStorage.removeItem('naznet_market_orders');
  } catch {
    // ignore storage errors
  }

  return migratedCount;
}
