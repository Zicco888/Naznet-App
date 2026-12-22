import {
  pbDb as supabase,
  fetchUserCalculatedBalance,
  runPbRequest,
  escapePbFilterValue,
} from './pocketbaseClient';
import {
  insertOrderSchemaAdaptive,
  isSamePhone,
  isSelfPurchaseDbConstraintError,
  isValidUuid,
  safeAmount,
  safeQuantity,
  SELF_INVOICE_ERROR_MESSAGE,
} from './ordersEscrow';
import {
  insertWalletTransactionAtomic,
  isCancelledOrderStatus,
  pbGetShopWallet,
  pbUpsertShopWalletBalance,
  readShopAvailableFromRow,
  updateShopRowSchemaAdaptive,
} from './shopWallet';
import { fetchUserFreezeStatusFromSupabase } from './accountFreeze';
import { updateUserBalance } from '../utils/userStorage';
import {
  checkLiveProductsStockAvailability,
  deductStockForCompletedSale,
  releaseReservedStockForCancelledOrder,
  reserveStockForPendingOrder,
} from './shopInventory';
import { getThumbnailUrl } from './imageOptimization';
import { qualifyReferralAfterSaleInSupabase } from './referralSettings';
import { settleStaffCommissionForOrder } from './staffCommissions';
import {
  DeliveryFeeBreakdownItem,
  DeliveryScope,
  InvoiceDeliveryOption,
  DELIVERY_OPTION_SHORT_LABELS,
  PICKUP_RECEIPT_NOTICE,
  formatClaimSplitConfirmation,
  formatDeliveryScopeLabel,
  normalizeDeliveryOption,
  recordNaznetDeliveryEarning,
} from './deliverySettings';
import {
  calculateSellerFee,
  fetchTransactionChargeSettings,
  getCachedTransactionChargeSettings,
  resolveRecordBuyerFee,
  resolveRecordNaznetTransactionEarnings,
  resolveRecordSellerFee,
} from './transactionCharges';

export const INVOICES_MIGRATION_SQL = `CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL,
  ref_no TEXT,
  invoice_date TEXT,
  shop_id UUID,
  seller_id UUID,
  buyer_id UUID,
  created_by UUID,
  buyer_name TEXT,
  buyer_phone TEXT,
  buyer_address TEXT,
  do_not_provide_line_item BOOLEAN DEFAULT false,
  sale_account TEXT DEFAULT 'Sale Account',
  po_number TEXT,
  po_date TEXT,
  items JSONB DEFAULT '[]',
  subtotal NUMERIC DEFAULT 0,
  discount NUMERIC DEFAULT 0,
  tax_percent NUMERIC DEFAULT 0,
  tax_amount NUMERIC DEFAULT 0,
  delivery_type TEXT DEFAULT 'pickup',
  delivery_fee NUMERIC DEFAULT 0,
  round_off NUMERIC DEFAULT 0,
  grand_total NUMERIC DEFAULT 0,
  amount_paid NUMERIC DEFAULT 0,
  balance_due NUMERIC DEFAULT 0,
  payment_method TEXT DEFAULT 'escrow',
  note TEXT,
  terms TEXT,
  due_date TEXT,
  status TEXT DEFAULT 'pending',
  escrow_code TEXT,
  escrow_status TEXT DEFAULT 'pending',
  escrow_claimed BOOLEAN DEFAULT false,
  escrow_claimed_at TIMESTAMPTZ,
  receipt_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS buyer_id UUID;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS ref_no TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS invoice_date TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS do_not_provide_line_item BOOLEAN DEFAULT false;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS sale_account TEXT DEFAULT 'Sale Account';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS po_number TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS po_date TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tax_percent NUMERIC DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS tax_amount NUMERIC DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS round_off NUMERIC DEFAULT 0;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS terms TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS escrow_code TEXT;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS escrow_status TEXT DEFAULT 'pending';
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS escrow_claimed BOOLEAN DEFAULT false;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS escrow_claimed_at TIMESTAMPTZ;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS receipt_url TEXT;
ALTER TABLE public.invoices ALTER COLUMN escrow_claimed SET DEFAULT false;
UPDATE public.invoices SET escrow_claimed = false WHERE escrow_claimed IS NULL;

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS escrow_code TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS invoice_number TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_number TEXT;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Seller can update own invoices" ON public.invoices;
CREATE POLICY "Seller can update own invoices" ON public.invoices
  FOR UPDATE
  USING (auth.uid() = seller_id OR auth.uid() = shop_id OR true)
  WITH CHECK (true);
DROP POLICY IF EXISTS "allow all" ON public.invoices;
CREATE POLICY "allow all" ON public.invoices FOR ALL USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoices TO anon, authenticated, service_role;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS no_self_purchase;
ALTER TABLE public.orders
  ADD CONSTRAINT no_self_purchase
  CHECK (buyer_id IS NULL OR seller_id IS NULL OR buyer_id <> seller_id) NOT VALID;

ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS no_self_invoice;
ALTER TABLE public.invoices
  ADD CONSTRAINT no_self_invoice
  CHECK (buyer_id IS NULL OR seller_id IS NULL OR buyer_id <> seller_id) NOT VALID;

NOTIFY pgrst, 'reload schema';`;

export interface InvoiceLineItem {
  id: string;
  productId?: string | number | null;
  name: string;
  unit?: string;
  productType?: string;
  bagWeight?: string;
  jerrycanSize?: string;
  description?: string;
  image?: string | null;
  qty: number;
  rate: number;
  total: number;
  isCustom?: boolean;
}

export interface InvoiceRiderInfo {
  id?: string;
  name?: string;
  phone?: string;
  vehicleType?: string;
  plateNumber?: string;
}

export interface ShopInvoice {
  id: string;
  invoice_number: string;
  ref_no?: string;
  invoice_date?: string;
  shop_id?: string | null;
  seller_id?: string | null;
  buyer_id?: string | null;
  created_by?: string | null;
  shop_name?: string;
  shop_phone?: string;
  shop_logo_url?: string | null;
  shop_location?: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_address?: string;
  customer_state?: string;
  do_not_provide_line_item?: boolean;
  sale_account?: string;
  po_number?: string;
  po_date?: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  tax_percent?: number;
  tax_amount?: number;
  deliveryOption?: InvoiceDeliveryOption;
  delivery_option?: InvoiceDeliveryOption;
  delivery_type: 'delivery' | 'pickup' | 'naznet_delivery' | 'shop_rider';
  delivery_scope?: DeliveryScope;
  delivery_fee: number;
  deliveryFee?: number;
  buyerFee?: number;
  buyer_fee?: number;
  sellerFee?: number;
  seller_fee?: number;
  naznetEarnings?: number;
  naznet_earnings?: number;
  delivery_breakdown?: DeliveryFeeBreakdownItem[];
  rider_info?: InvoiceRiderInfo | null;
  round_off?: number;
  grand_total: number;
  amount_paid: number;
  balance_due: number;
  payment_method: 'escrow' | string;
  note?: string;
  terms?: string;
  due_date?: string;
  status: 'pending' | 'pending_escrow' | 'completed' | 'paid' | 'draft' | string;
  escrow_code?: string | null;
  escrow_status?: 'pending' | 'released' | string;
  escrow_claimed?: boolean;
  escrow_claimed_at?: string | null;
  receipt_url?: string | null;
  created_at: string;
}

export interface ShopCustomerOption {
  id: string;
  name: string;
  phone: string;
  address?: string;
}

let invoicesTableMissing = false;
const INVOICES_FALLBACK_KEY = 'naznet_invoices_fallback_v1';
const TRADE_NOTIFS_KEY = 'naznet_trade_notifications_v1';
const CUSTOMERS_STORAGE_KEY = 'naznet_shop_customers_v1';

export interface StoredTradeNotification {
  id: string;
  userId?: string | null;
  title: string;
  message: string;
  time: string;
  read: boolean;
  invoiceNumber?: string;
  invoiceId?: string;
}

export function saveTradeCompletionNotification(notif: StoredTradeNotification): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(TRADE_NOTIFS_KEY);
    const existing: StoredTradeNotification[] = raw ? JSON.parse(raw) : [];
    const filtered = (Array.isArray(existing) ? existing : []).filter(
      (n) => n.id !== notif.id
    );
    localStorage.setItem(TRADE_NOTIFS_KEY, JSON.stringify([notif, ...filtered].slice(0, 60)));
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('naznet_completion_notification', { detail: notif }));
  }
}

export function readTradeCompletionNotificationsForUser(
  userId?: string | null
): StoredTradeNotification[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(TRADE_NOTIFS_KEY);
    const list: StoredTradeNotification[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter((n) => !n.userId || !userId || n.userId === userId);
  } catch {
    return [];
  }
}

export function markTradeNotificationsReadInStorage(userId?: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(TRADE_NOTIFS_KEY);
    const list: StoredTradeNotification[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return;
    const updated = list.map((n) =>
      !n.userId || !userId || n.userId === userId ? { ...n, read: true } : n
    );
    localStorage.setItem(TRADE_NOTIFS_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
}

function isMissingInvoicesTable(err?: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    (msg.includes('invoices') && msg.includes('does not exist'))
  );
}

function readLocalInvoicesFallback(): ShopInvoice[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(INVOICES_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalInvoiceFallback(inv: ShopInvoice): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const existing = readLocalInvoicesFallback().filter((r) => r.id !== inv.id);
    localStorage.setItem(INVOICES_FALLBACK_KEY, JSON.stringify([inv, ...existing].slice(0, 100)));
  } catch {
    // ignore storage quota
  }
}

export function deleteLocalInvoiceFallback(invoiceId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const remaining = readLocalInvoicesFallback().filter((r) => r.id !== invoiceId);
    localStorage.setItem(INVOICES_FALLBACK_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
}

/**
 * Format Nigerian Naira amounts cleanly with 2 decimals matching Tally/Vyapar rows:
 * e.g. ₦ 42,500.00
 */
export function formatNaira(amount: number, includeSymbol = true): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = num.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return includeSymbol ? `₦ ${formatted}` : formatted;
}

/**
 * Format YYYY-MM-DD (or ISO) into DD-MM-YYYY e.g. "16-11-2026"
 */
export function formatInvoiceDateDisplay(dateStr?: string | null): string {
  if (!dateStr) {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }
  const isoMatch = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
  }
  const d = new Date(dateStr);
  if (!Number.isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }
  return String(dateStr);
}

/**
 * Validate whether an image URL is usable (ignores ephemeral blob:/content:/file: URLs).
 */
export function isValidShopImageUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = String(url).trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return false;
  if (/^(blob:|content:|file:)/i.test(trimmed)) return false;
  return /^(https?:\/\/|data:image\/|\/)/i.test(trimmed);
}

/**
 * Resolve unswapped photo fields cleanly across possible Supabase column variants.
 */
export function resolveShopPhotoFields(row: any): {
  logoUrl: string | null;
  ownerPhotoUrl: string | null;
  cacCertificateUrl: string | null;
} {
  if (!row || typeof row !== 'object') {
    return { logoUrl: null, ownerPhotoUrl: null, cacCertificateUrl: null };
  }
  const rawLogo = row.logo_url || row.shop_logo || row.logo || null;
  const rawOwner =
    row.owner_photo_url ||
    row.owner_photo ||
    row.owner_image ||
    row.owner_id_photo ||
    row.profile_photo ||
    null;
  const rawCac =
    row.cac_certificate_url || row.cac_document || row.cac_image || null;

  const clean = (v: any) => (isValidShopImageUrl(v) ? String(v).trim() : null);

  return {
    logoUrl: clean(rawLogo),
    ownerPhotoUrl: clean(rawOwner),
    cacCertificateUrl: clean(rawCac),
  };
}

/**
 * Live fetch of shop profile fields (name, phone, logo_url, location) from public.shops
 * with fallbacks: shop_id -> seller_id (owner_id) -> exact/case-insensitive shop_name.
 */
export async function fetchLiveShopDetailsForInvoice(params: {
  shopId?: string | null;
  sellerId?: string | null;
  shopName?: string | null;
}): Promise<{
  id?: string;
  ownerId?: string | null;
  name?: string;
  phone?: string;
  logoUrl: string | null;
  ownerName?: string | null;
  ownerPhotoUrl?: string | null;
  cacCertificateUrl?: string | null;
  cacVerified?: boolean;
  location?: string;
} | null> {
  const { shopId, sellerId, shopName } = params;
  let shopRow: any = null;

  try {
    if (shopId && isValidUuid(shopId)) {
      const { data } = await supabase
        .from('shops')
        .select('*')
        .eq('id', shopId)
        .maybeSingle();
      if (data) shopRow = data;
    }

    if (!shopRow && sellerId && isValidUuid(sellerId)) {
      const { data } = await supabase
        .from('shops')
        .select('*')
        .eq('owner_id', sellerId)
        .limit(1)
        .maybeSingle();
      if (data) shopRow = data;
    }

    if (!shopRow && shopName && shopName.trim()) {
      const cleanName = shopName.trim();
      const { data: exact } = await supabase
        .from('shops')
        .select('*')
        .eq('name', cleanName)
        .limit(1)
        .maybeSingle();
      if (exact) {
        shopRow = exact;
      } else {
        const { data: ilikeRow } = await supabase
          .from('shops')
          .select('*')
          .ilike('name', cleanName)
          .limit(1)
          .maybeSingle();
        if (ilikeRow) shopRow = ilikeRow;
      }
    }
  } catch (err) {
    console.warn('[ShopInvoices] fetchLiveShopDetailsForInvoice note:', err);
  }

  if (!shopRow) return null;
  const photos = resolveShopPhotoFields(shopRow);
  const loc =
    [shopRow.stall_number, shopRow.market_name || shopRow.market, shopRow.state]
      .filter(Boolean)
      .join(', ') || undefined;

  return {
    id: shopRow.id ? String(shopRow.id) : undefined,
    ownerId: shopRow.owner_id ? String(shopRow.owner_id) : null,
    name: shopRow.name ? String(shopRow.name) : undefined,
    phone: shopRow.phone ? String(shopRow.phone) : undefined,
    logoUrl: photos.logoUrl,
    ownerName: shopRow.owner_name ? String(shopRow.owner_name) : null,
    ownerPhotoUrl: photos.ownerPhotoUrl,
    cacCertificateUrl: photos.cacCertificateUrl,
    cacVerified: Boolean(shopRow.cac_verified),
    location: loc,
  };
}

export function isSelfInvoiceRow(
  inv: Partial<ShopInvoice> | any,
  shopOwnerId?: string | null,
  shopOwnerPhone?: string | null
): boolean {
  if (!inv) return false;
  const buyerId = String(inv.buyer_id || '').trim();
  const sellerIds = [inv.seller_id, shopOwnerId].map((v) => String(v || '').trim()).filter(Boolean);
  if (buyerId && sellerIds.some((sid) => sid === buyerId)) {
    return true;
  }
  const buyerPhone = String(inv.buyer_phone || '').trim();
  const sellerPhones = [inv.shop_phone, shopOwnerPhone].filter(Boolean);
  if (buyerPhone && sellerPhones.some((sp) => isSamePhone(buyerPhone, String(sp)))) {
    return true;
  }
  return false;
}

export function buildShopShortCode(shopName: string): string {
  const words = String(shopName || 'NAZ')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).slice(0, 3);
  }
  return (words[0] || 'SHP').slice(0, 3);
}

export async function generateNextInvoiceNumber(
  shopId?: string | null,
  shopName?: string | null
): Promise<string> {
  const year = new Date().getFullYear();
  const shortCode = buildShopShortCode(shopName || 'SHOP');
  let existingCount = 0;

  try {
    if (shopId && isValidUuid(shopId) && !invoicesTableMissing) {
      const { count, error } = await supabase
        .from('invoices')
        .select('id', { count: 'exact', head: true })
        .eq('shop_id', shopId);
      if (error && isMissingInvoicesTable(error)) {
        invoicesTableMissing = true;
      } else if (typeof count === 'number') {
        existingCount = count;
      }
    }
  } catch {
    // ignore count error
  }

  const localCount = readLocalInvoicesFallback().filter(
    (r) => (shopId && r.shop_id === shopId) || (shopName && r.shop_name === shopName)
  ).length;

  const nextSeq = Math.max(existingCount, localCount) + 1;
  const seqStr = String(nextSeq).padStart(3, '0');
  return `INV-${year}-${shortCode}-${seqStr}`;
}

function mapInvoiceRow(r: any): ShopInvoice {
  const itemsRaw = Array.isArray(r.items) ? r.items : [];
  const items: InvoiceLineItem[] = itemsRaw.map((it: any, idx: number) => {
    const qty = safeQuantity(it?.qty ?? it?.quantity, 1);
    const rate = safeAmount(it?.rate ?? it?.price, 0);
    const total = safeAmount(it?.total, qty * rate);
    return {
      id: String(it?.id || `item_${idx}`),
      productId: it?.productId ?? it?.product_id ?? null,
      name: String(it?.name || 'Item'),
      unit: it?.unit ? String(it.unit) : 'Pcs',
      productType: it?.productType ? String(it.productType) : it?.product_type ? String(it.product_type) : undefined,
      bagWeight: it?.bagWeight ? String(it.bagWeight) : it?.bag_weight ? String(it.bag_weight) : undefined,
      jerrycanSize: it?.jerrycanSize ? String(it.jerrycanSize) : it?.jerrycan_size ? String(it.jerrycan_size) : undefined,
      description: it?.description ? String(it.description) : '',
      image: it?.image || null,
      qty,
      rate,
      total,
      isCustom: Boolean(it?.isCustom),
    };
  });

  const firstItemMeta: any = itemsRaw[0] || {};
  const subtotal = safeAmount(r.subtotal, items.reduce((s, i) => s + i.total, 0));
  const discount = safeAmount(r.discount, 0);
  const taxPercent = safeAmount(r.tax_percent, 0);
  const taxAmount = safeAmount(r.tax_amount, 0);
  const deliveryFee = safeAmount(
    r.deliveryFee ?? r.delivery_fee ?? firstItemMeta.deliveryFee ?? firstItemMeta.delivery_fee,
    0
  );
  const resolvedDeliveryOption = normalizeDeliveryOption(
    r.deliveryOption ??
      r.delivery_option ??
      r.delivery_type ??
      firstItemMeta.deliveryOption ??
      firstItemMeta.delivery_option,
    deliveryFee
  );
  const resolvedBreakdown: DeliveryFeeBreakdownItem[] | undefined = Array.isArray(r.delivery_breakdown)
    ? r.delivery_breakdown
    : Array.isArray(firstItemMeta.delivery_breakdown)
    ? firstItemMeta.delivery_breakdown
    : undefined;
  const rawScope = String(
    r.delivery_scope ||
      r.deliveryScope ||
      firstItemMeta.delivery_scope ||
      firstItemMeta.deliveryScope ||
      resolvedBreakdown?.[0]?.scope ||
      ''
  )
    .trim()
    .toLowerCase();
  const resolvedDeliveryScope: DeliveryScope | undefined =
    rawScope === 'nationwide' ? 'nationwide' : rawScope === 'in_state' ? 'in_state' : undefined;
  const resolvedRiderInfo: InvoiceRiderInfo | null =
    r.rider_info || r.riderInfo || firstItemMeta.rider_info || null;
  const resolvedCustomerState = String(
    r.customer_state || r.customerState || firstItemMeta.customer_state || ''
  ).trim();
  const buyerFee = resolveRecordBuyerFee({ ...r, items: itemsRaw });
  const sellerFee = resolveRecordSellerFee({ ...r, items: itemsRaw });
  const naznetEarnings = resolveRecordNaznetTransactionEarnings({
    ...r,
    items: itemsRaw,
    buyerFee,
    sellerFee,
  });
  const roundOff = Number.isFinite(Number(r.round_off)) ? Number(r.round_off) : 0;
  const grandTotal = safeAmount(
    r.grand_total,
    Math.max(0, subtotal - discount + taxAmount + deliveryFee + buyerFee + roundOff)
  );
  const amountPaid = safeAmount(r.amount_paid, 0);
  const balanceDue = safeAmount(r.balance_due, Math.max(0, grandTotal - amountPaid));

  return {
    id: String(r.id),
    invoice_number: String(r.invoice_number || `INV-${String(r.id).slice(0, 4)}`),
    ref_no: r.ref_no ? String(r.ref_no) : '',
    invoice_date: r.invoice_date ? String(r.invoice_date) : String(r.created_at || new Date().toISOString()).slice(0, 10),
    shop_id: r.shop_id ? String(r.shop_id) : null,
    seller_id: r.seller_id ? String(r.seller_id) : null,
    buyer_id: r.buyer_id ? String(r.buyer_id) : null,
    created_by: r.created_by ? String(r.created_by) : null,
    shop_name: r.shop_name ? String(r.shop_name) : undefined,
    shop_phone: r.shop_phone ? String(r.shop_phone) : undefined,
    shop_logo_url: isValidShopImageUrl(r.shop_logo_url)
      ? String(r.shop_logo_url).trim()
      : isValidShopImageUrl(r.logo_url)
      ? String(r.logo_url).trim()
      : null,
    shop_location: r.shop_location || undefined,
    buyer_name: String(r.buyer_name || 'Walk-In-Customer'),
    buyer_phone: String(r.buyer_phone || ''),
    buyer_address: r.buyer_address ? String(r.buyer_address) : '',
    customer_state: resolvedCustomerState || undefined,
    do_not_provide_line_item: Boolean(r.do_not_provide_line_item),
    sale_account: r.sale_account ? String(r.sale_account) : 'Sale Account',
    po_number: r.po_number ? String(r.po_number) : '',
    po_date: r.po_date ? String(r.po_date) : '',
    items,
    subtotal,
    discount,
    tax_percent: taxPercent,
    tax_amount: taxAmount,
    deliveryOption: resolvedDeliveryOption,
    delivery_option: resolvedDeliveryOption,
    delivery_type: resolvedDeliveryOption,
    delivery_scope: resolvedDeliveryScope,
    delivery_fee: deliveryFee,
    deliveryFee,
    buyerFee,
    buyer_fee: buyerFee,
    sellerFee,
    seller_fee: sellerFee,
    naznetEarnings,
    naznet_earnings: naznetEarnings,
    delivery_breakdown: resolvedBreakdown,
    rider_info: resolvedRiderInfo,
    round_off: roundOff,
    grand_total: grandTotal,
    amount_paid: amountPaid,
    balance_due: balanceDue,
    payment_method: String(r.payment_method || 'escrow'),
    note: r.note ? String(r.note) : '',
    terms: r.terms
      ? String(r.terms)
      : 'Goods once sold cannot be returned. Protected by Naznet Escrow.',
    due_date: r.due_date ? String(r.due_date) : '',
    status: String(r.status || (balanceDue === 0 ? 'paid' : 'pending')),
    escrow_code: r.escrow_code ? String(r.escrow_code) : null,
    escrow_status: r.escrow_status ? String(r.escrow_status) : undefined,
    escrow_claimed: r.escrow_claimed === true,
    escrow_claimed_at: r.escrow_claimed_at ? String(r.escrow_claimed_at) : null,
    receipt_url: r.receipt_url ? String(r.receipt_url) : null,
    created_at: String(r.created_at || new Date().toISOString()),
  };
}

export async function createInvoiceInSupabase(input: {
  id?: string;
  invoice_number: string;
  ref_no?: string;
  invoice_date?: string;
  shop_id?: string | null;
  seller_id?: string | null;
  buyer_id?: string | null;
  created_by?: string | null;
  shop_name: string;
  shop_phone?: string;
  shop_logo_url?: string | null;
  shop_location?: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_address?: string;
  customer_state?: string;
  do_not_provide_line_item?: boolean;
  sale_account?: string;
  po_number?: string;
  po_date?: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  tax_percent?: number;
  tax_amount?: number;
  deliveryOption?: InvoiceDeliveryOption;
  delivery_type: 'delivery' | 'pickup' | 'naznet_delivery' | 'shop_rider';
  delivery_scope?: DeliveryScope;
  delivery_fee: number;
  buyerFee?: number;
  buyer_fee?: number;
  sellerFee?: number;
  seller_fee?: number;
  naznetEarnings?: number;
  naznet_earnings?: number;
  delivery_breakdown?: DeliveryFeeBreakdownItem[];
  rider_info?: InvoiceRiderInfo | null;
  round_off?: number;
  grand_total: number;
  amount_paid: number;
  balance_due: number;
  payment_method: string;
  note?: string;
  terms?: string;
  due_date?: string;
  status?: 'pending' | 'pending_escrow' | 'completed' | 'paid' | 'draft' | string;
  escrow_code?: string | null;
  escrow_status?: string;
  escrow_claimed?: boolean;
  escrow_claimed_at?: string | null;
  receipt_url?: string | null;
}): Promise<{
  success: boolean;
  invoice?: ShopInvoice;
  tableMissing?: boolean;
  error?: string;
}> {
  const existingPbId =
    input.id && /^[a-z0-9]{15}$/i.test(String(input.id).trim()) ? String(input.id).trim() : '';
  const localFallbackId = existingPbId || `inv_${Date.now()}`;

  // BACKEND / DB BYPASS GUARD: FIRST LINE — block self-invoice before any insert
  const cleanBuyerId = isValidUuid(input.buyer_id) ? String(input.buyer_id).trim() : null;
  const cleanSellerId = isValidUuid(input.seller_id) ? String(input.seller_id).trim() : null;
  if (cleanBuyerId && cleanSellerId && cleanBuyerId === cleanSellerId) {
    return { success: false, error: SELF_INVOICE_ERROR_MESSAGE };
  }
  if (input.buyer_phone && input.shop_phone && isSamePhone(input.buyer_phone, input.shop_phone)) {
    return { success: false, error: SELF_INVOICE_ERROR_MESSAGE };
  }

  const liveShopCheck = await fetchLiveShopDetailsForInvoice({
    shopId: input.shop_id,
    sellerId: input.seller_id,
    shopName: input.shop_name,
  });
  if (
    liveShopCheck &&
    ((cleanBuyerId && liveShopCheck.ownerId && cleanBuyerId === String(liveShopCheck.ownerId).trim()) ||
      (input.buyer_phone && liveShopCheck.phone && isSamePhone(input.buyer_phone, liveShopCheck.phone)))
  ) {
    return { success: false, error: SELF_INVOICE_ERROR_MESSAGE };
  }

  const resolvedStatus =
    input.status || (input.balance_due <= 0 && input.grand_total > 0 ? 'paid' : 'pending');

  let resolvedLogoUrl = isValidShopImageUrl(input.shop_logo_url)
    ? String(input.shop_logo_url).trim()
    : null;
  if (!resolvedLogoUrl && liveShopCheck?.logoUrl) {
    resolvedLogoUrl = liveShopCheck.logoUrl;
  }

  const resolvedDeliveryOption = normalizeDeliveryOption(
    input.deliveryOption ?? input.delivery_type,
    input.delivery_fee
  );
  const resolvedDeliveryFee =
    resolvedDeliveryOption === 'naznet_delivery' ? safeAmount(input.delivery_fee, 0) : 0;

  const resolvedDeliveryScope: DeliveryScope | undefined =
    input.delivery_scope || input.delivery_breakdown?.[0]?.scope || undefined;

  const resolvedBuyerFee = safeAmount(input.buyerFee ?? input.buyer_fee, 0);
  const resolvedSellerFee = safeAmount(input.sellerFee ?? input.seller_fee, 0);
  const resolvedNaznetEarnings = safeAmount(
    input.naznetEarnings ?? input.naznet_earnings,
    resolvedBuyerFee + resolvedSellerFee
  );

  // Embed deliveryOption/scope/breakdown/state/fees on first item so PocketBase always round-trips them even if columns are omitted
  const enrichedItemsForStorage = input.items.map((it, idx) =>
    idx === 0
      ? {
          ...it,
          deliveryOption: resolvedDeliveryOption,
          delivery_option: resolvedDeliveryOption,
          delivery_scope: resolvedDeliveryScope,
          deliveryFee: resolvedDeliveryFee,
          delivery_fee: resolvedDeliveryFee,
          buyerFee: resolvedBuyerFee,
          buyer_fee: resolvedBuyerFee,
          sellerFee: resolvedSellerFee,
          seller_fee: resolvedSellerFee,
          naznetEarnings: resolvedNaznetEarnings,
          naznet_earnings: resolvedNaznetEarnings,
          customer_state: input.customer_state || undefined,
          delivery_breakdown: input.delivery_breakdown || undefined,
          rider_info: input.rider_info || undefined,
        }
      : it
  );

  const fullInvoiceObj: ShopInvoice = {
    id: localFallbackId,
    invoice_number: input.invoice_number.trim() || 'INV-1',
    ref_no: (input.ref_no || '').trim(),
    invoice_date: input.invoice_date || new Date().toISOString().slice(0, 10),
    shop_id: isValidUuid(input.shop_id) ? input.shop_id : null,
    seller_id: isValidUuid(input.seller_id) ? input.seller_id : null,
    buyer_id: isValidUuid(input.buyer_id) ? input.buyer_id : null,
    created_by: isValidUuid(input.created_by) ? input.created_by : null,
    shop_name: input.shop_name,
    shop_phone: input.shop_phone,
    shop_logo_url: resolvedLogoUrl,
    shop_location: input.shop_location,
    buyer_name: input.buyer_name.trim() || 'Walk-In-Customer',
    buyer_phone: (input.buyer_phone || '').trim(),
    buyer_address: (input.buyer_address || '').trim(),
    customer_state: (input.customer_state || '').trim() || undefined,
    do_not_provide_line_item: Boolean(input.do_not_provide_line_item),
    sale_account: input.sale_account || 'Sale Account',
    po_number: (input.po_number || '').trim(),
    po_date: input.po_date || '',
    items: input.items,
    subtotal: safeAmount(input.subtotal, 0),
    discount: safeAmount(input.discount, 0),
    tax_percent: safeAmount(input.tax_percent, 0),
    tax_amount: safeAmount(input.tax_amount, 0),
    deliveryOption: resolvedDeliveryOption,
    delivery_option: resolvedDeliveryOption,
    delivery_type: resolvedDeliveryOption,
    delivery_scope: resolvedDeliveryScope,
    delivery_fee: resolvedDeliveryFee,
    deliveryFee: resolvedDeliveryFee,
    buyerFee: resolvedBuyerFee,
    buyer_fee: resolvedBuyerFee,
    sellerFee: resolvedSellerFee,
    seller_fee: resolvedSellerFee,
    naznetEarnings: resolvedNaznetEarnings,
    naznet_earnings: resolvedNaznetEarnings,
    delivery_breakdown: input.delivery_breakdown,
    rider_info: input.rider_info || null,
    round_off: Number.isFinite(Number(input.round_off)) ? Number(input.round_off) : 0,
    grand_total: safeAmount(input.grand_total, 0),
    amount_paid: safeAmount(input.amount_paid, 0),
    balance_due: safeAmount(input.balance_due, 0),
    payment_method: 'escrow',
    note: (input.note || '').trim(),
    terms:
      (input.terms || '').trim() ||
      'Goods once sold cannot be returned. Protected by Naznet Escrow.',
    due_date: input.due_date || '',
    status: resolvedStatus,
    escrow_code: input.escrow_code || null,
    escrow_status: input.escrow_status || undefined,
    escrow_claimed: Boolean(input.escrow_claimed),
    escrow_claimed_at: input.escrow_claimed_at || null,
    receipt_url: input.receipt_url || null,
    created_at: new Date().toISOString(),
  };

  if (!invoicesTableMissing) {
    const dbPayload: Record<string, any> = {
      ...(existingPbId ? { id: existingPbId } : {}),
      invoice_number: fullInvoiceObj.invoice_number,
      ref_no: fullInvoiceObj.ref_no || null,
      invoice_date: fullInvoiceObj.invoice_date || null,
      shop_id: fullInvoiceObj.shop_id,
      seller_id: fullInvoiceObj.seller_id,
      buyer_id: fullInvoiceObj.buyer_id,
      created_by: fullInvoiceObj.created_by,
      shop_name: fullInvoiceObj.shop_name || null,
      shop_phone: fullInvoiceObj.shop_phone || null,
      shop_logo_url: resolvedLogoUrl,
      shop_location: fullInvoiceObj.shop_location || null,
      buyer_name: fullInvoiceObj.buyer_name,
      buyer_phone: fullInvoiceObj.buyer_phone || null,
      buyer_address: fullInvoiceObj.buyer_address || null,
      customer_state: fullInvoiceObj.customer_state || null,
      do_not_provide_line_item: fullInvoiceObj.do_not_provide_line_item,
      sale_account: fullInvoiceObj.sale_account,
      po_number: fullInvoiceObj.po_number || null,
      po_date: fullInvoiceObj.po_date || null,
      items: enrichedItemsForStorage,
      subtotal: fullInvoiceObj.subtotal,
      discount: fullInvoiceObj.discount,
      tax_percent: fullInvoiceObj.tax_percent,
      tax_amount: fullInvoiceObj.tax_amount,
      deliveryOption: resolvedDeliveryOption,
      delivery_option: resolvedDeliveryOption,
      delivery_type: resolvedDeliveryOption,
      delivery_scope: resolvedDeliveryScope || null,
      deliveryFee: resolvedDeliveryFee,
      delivery_fee: resolvedDeliveryFee,
      buyerFee: resolvedBuyerFee,
      buyer_fee: resolvedBuyerFee,
      sellerFee: resolvedSellerFee,
      seller_fee: resolvedSellerFee,
      naznetEarnings: resolvedNaznetEarnings,
      naznet_earnings: resolvedNaznetEarnings,
      delivery_breakdown: fullInvoiceObj.delivery_breakdown || null,
      rider_info: fullInvoiceObj.rider_info || null,
      round_off: fullInvoiceObj.round_off,
      grand_total: fullInvoiceObj.grand_total,
      amount_paid: fullInvoiceObj.amount_paid,
      balance_due: fullInvoiceObj.balance_due,
      payment_method: fullInvoiceObj.payment_method,
      note: fullInvoiceObj.note || null,
      terms: fullInvoiceObj.terms || null,
      due_date: fullInvoiceObj.due_date || null,
      status: resolvedStatus,
      escrow_code: fullInvoiceObj.escrow_code || null,
      escrow_status: fullInvoiceObj.escrow_status || 'pending',
      escrow_claimed: Boolean(fullInvoiceObj.escrow_claimed),
      escrow_claimed_at: fullInvoiceObj.escrow_claimed_at || null,
      receipt_url: fullInvoiceObj.receipt_url || null,
    };

    for (let attempt = 0; attempt < 18; attempt++) {
      const { data, error } = await supabase
        .from('invoices')
        .upsert(dbPayload, { onConflict: 'id' })
        .select('*')
        .maybeSingle();

      if (!error && data) {
        const merged: ShopInvoice = {
          ...fullInvoiceObj,
          ...mapInvoiceRow(data),
          shop_name: input.shop_name,
          shop_phone: input.shop_phone,
          shop_logo_url: resolvedLogoUrl || mapInvoiceRow(data).shop_logo_url || null,
          shop_location: input.shop_location,
        };
        return {
          success: true,
          invoice: merged,
          tableMissing: false,
        };
      }

      if (error && isSelfPurchaseDbConstraintError(error)) {
        return {
          success: false,
          error: SELF_INVOICE_ERROR_MESSAGE,
        };
      }

      if (error && isMissingInvoicesTable(error)) {
        invoicesTableMissing = true;
        break;
      }

      const missingMatch = error?.message?.match(/Could not find the '([^']+)' column/i);
      if (missingMatch?.[1] && Object.prototype.hasOwnProperty.call(dbPayload, missingMatch[1])) {
        delete dbPayload[missingMatch[1]];
        continue;
      }

      return {
        success: false,
        error: error?.message || 'Unable to save invoice.',
      };
    }
  }

  writeLocalInvoiceFallback(fullInvoiceObj);
  return {
    success: true,
    invoice: fullInvoiceObj,
    tableMissing: true,
  };
}

async function enrichInvoicesWithShopDetails(invoices: ShopInvoice[]): Promise<ShopInvoice[]> {
  if (invoices.length === 0) return invoices;

  const shopIds = Array.from(
    new Set(invoices.map((i) => i.shop_id).filter((id): id is string => Boolean(id && isValidUuid(id))))
  );
  const sellerIds = Array.from(
    new Set(invoices.map((i) => i.seller_id).filter((id): id is string => Boolean(id && isValidUuid(id))))
  );
  const shopNames = Array.from(
    new Set(
      invoices
        .filter((i) => !i.shop_id && i.shop_name)
        .map((i) => String(i.shop_name).trim())
        .filter(Boolean)
    )
  );

  if (shopIds.length === 0 && sellerIds.length === 0 && shopNames.length === 0) {
    return invoices;
  }

  try {
    const byId = new Map<string, any>();
    const byOwnerId = new Map<string, any>();
    const byLowerName = new Map<string, any>();

    const registerShop = (s: any) => {
      if (!s) return;
      if (s.id) byId.set(String(s.id), s);
      if (s.owner_id) byOwnerId.set(String(s.owner_id), s);
      if (s.name) byLowerName.set(String(s.name).trim().toLowerCase(), s);
    };

    const LIGHTWEIGHT_SHOP_COLS = 'id, owner_id, name, phone, logo_url, stall_number, market_name, state';

    if (shopIds.length > 0) {
      const { data: shops } = await supabase
        .from('shops')
        .select(LIGHTWEIGHT_SHOP_COLS)
        .in('id', shopIds);
      (shops || []).forEach(registerShop);
    }

    if (sellerIds.length > 0) {
      const missingSellerIds = sellerIds.filter((oid) => !byOwnerId.has(oid));
      if (missingSellerIds.length > 0) {
        const { data: ownerShops } = await supabase
          .from('shops')
          .select(LIGHTWEIGHT_SHOP_COLS)
          .in('owner_id', missingSellerIds);
        (ownerShops || []).forEach(registerShop);
      }
    }

    if (shopNames.length > 0) {
      const missingNames = shopNames.filter((n) => !byLowerName.has(n.toLowerCase()));
      if (missingNames.length > 0) {
        const { data: namedShops } = await supabase
          .from('shops')
          .select(LIGHTWEIGHT_SHOP_COLS)
          .in('name', missingNames);
        (namedShops || []).forEach(registerShop);
      }
    }

    return invoices.map((inv) => {
      const s =
        (inv.shop_id ? byId.get(String(inv.shop_id)) : null) ||
        (inv.seller_id ? byOwnerId.get(String(inv.seller_id)) : null) ||
        (inv.shop_name ? byLowerName.get(String(inv.shop_name).trim().toLowerCase()) : null);
      if (!s) return inv;
      const photos = resolveShopPhotoFields(s);
      // Prefer live public.shops logo_url so newly uploaded shop logos show on all receipts immediately
      const resolvedLogo =
        photos.logoUrl || (isValidShopImageUrl(inv.shop_logo_url) ? inv.shop_logo_url : null) || null;
      return {
        ...inv,
        shop_id: inv.shop_id || (s.id ? String(s.id) : null),
        shop_name: inv.shop_name || s.name || undefined,
        shop_phone: inv.shop_phone || s.phone || undefined,
        shop_logo_url: resolvedLogo,
        shop_location:
          inv.shop_location ||
          [s.stall_number, s.market_name || s.market, s.state].filter(Boolean).join(', ') ||
          undefined,
      };
    });
  } catch {
    return invoices;
  }
}

export async function fetchInvoicesForShopFromSupabase(
  shopId?: string | null,
  sellerId?: string | null,
  limit = 20
): Promise<{ invoices: ShopInvoice[]; tableMissing: boolean }> {
  const localMatches = readLocalInvoicesFallback().filter(
    (r) => (shopId && r.shop_id === shopId) || (sellerId && r.seller_id === sellerId)
  );

  if (invoicesTableMissing) {
    return { invoices: localMatches, tableMissing: true };
  }

  const orParts: string[] = [];
  if (shopId && isValidUuid(shopId)) orParts.push(`shop_id.eq.${shopId}`);
  if (sellerId && isValidUuid(sellerId)) orParts.push(`seller_id.eq.${sellerId}`);

  if (orParts.length === 0) {
    return { invoices: localMatches, tableMissing: false };
  }

  const safeLimit = Math.max(1, limit);
  const { data, error } = await supabase
    .from('invoices')
    .select('*')
    .or(orParts.join(','))
    .order('created_at', { ascending: false })
    .range(0, safeLimit - 1);

  if (error) {
    if (isMissingInvoicesTable(error)) {
      invoicesTableMissing = true;
      return { invoices: localMatches, tableMissing: true };
    }
    return { invoices: localMatches, tableMissing: false };
  }

  const dbInvoices = Array.isArray(data) ? data.map(mapInvoiceRow) : [];
  const merged = new Map<string, ShopInvoice>();
  dbInvoices.forEach((inv) => merged.set(inv.id, inv));
  localMatches.forEach((inv) => {
    if (!merged.has(inv.id)) merged.set(inv.id, inv);
  });

  const sorted = Array.from(merged.values()).sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  return {
    invoices: await enrichInvoicesWithShopDetails(sorted),
    tableMissing: false,
  };
}

export async function fetchInvoicesForBuyerFromSupabase(
  buyerId?: string | null,
  buyerPhone?: string | null,
  limit = 20
): Promise<{ invoices: ShopInvoice[]; tableMissing: boolean }> {
  if (!buyerId || !isValidUuid(buyerId)) {
    return { invoices: [], tableMissing: false };
  }

  const localMatches = readLocalInvoicesFallback().filter(
    (r) => r.buyer_id === buyerId || r.created_by === buyerId
  );

  const orClauses = [`buyer_id.eq.${buyerId}`, `created_by.eq.${buyerId}`];
  const cleanPhone = buyerPhone ? String(buyerPhone).trim() : '';
  if (cleanPhone && /^[+0-9]{7,16}$/.test(cleanPhone)) {
    orClauses.push(`buyer_phone.eq.${cleanPhone}`);
  }

  const safeLimit = Math.max(1, limit);
  const { data, error } = await supabase
    .from('invoices')
    .select('*')
    .or(orClauses.join(','))
    .order('created_at', { ascending: false })
    .range(0, safeLimit - 1);

  if (error) {
    if (isMissingInvoicesTable(error)) {
      invoicesTableMissing = true;
      return { invoices: localMatches, tableMissing: true };
    }
    return { invoices: localMatches, tableMissing: false };
  }

  invoicesTableMissing = false;
  const dbInvoices = Array.isArray(data) ? data.map(mapInvoiceRow) : [];
  return { invoices: await enrichInvoicesWithShopDetails(dbInvoices), tableMissing: false };
}

export async function fetchInvoicesByNumbersFromSupabase(
  invoiceNumbers: string[]
): Promise<ShopInvoice[]> {
  const cleanNums = Array.from(
    new Set(
      (invoiceNumbers || [])
        .map((n) => String(n || '').replace(/-SELLER$/i, '').trim())
        .filter((n) => /^INV-/i.test(n))
    )
  );
  if (cleanNums.length === 0) return [];

  const { data, error } = await supabase
    .from('invoices')
    .select('*')
    .in('invoice_number', cleanNums)
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(data)) {
    return [];
  }
  invoicesTableMissing = false;
  return enrichInvoicesWithShopDetails(data.map(mapInvoiceRow));
}

let shopOrdersTableMissing = false;

async function findOrderRowInTable(
  tableName: 'orders' | 'shop_orders',
  params: {
    orderId?: string | null;
    reference?: string | null;
    userId?: string | null;
    shopId?: string | null;
    amount?: number;
  }
): Promise<any | null> {
  if (tableName === 'shop_orders' && shopOrdersTableMissing) return null;
  const { orderId, reference, userId, shopId, amount } = params;

  try {
    if (orderId && isValidUuid(orderId)) {
      const { data, error } = await supabase
        .from(tableName)
        .select('*')
        .eq('id', orderId)
        .maybeSingle();
      if (error && (error.code === '42P01' || error.code === 'PGRST205')) {
        if (tableName === 'shop_orders') shopOrdersTableMissing = true;
        return null;
      }
      if (data) return data;
    }

    const cleanRef = reference ? String(reference).replace(/-SELLER$/i, '').trim() : '';
    if (cleanRef) {
      const strippedInvRef = cleanRef.replace(/^INV-/i, '').trim();
      const shortPrefix = strippedInvRef.replace(/^(ORD|NZ)-/i, '').toLowerCase();
      const candidateRefs = Array.from(
        new Set([
          cleanRef,
          strippedInvRef,
          strippedInvRef ? `INV-${strippedInvRef}` : '',
        ].filter(Boolean))
      );

      // Try exact order_number or invoice_number match first (works for ORD-*, NZ-*, INV-NZ-*, INV-*)
      const orClauses = candidateRefs
        .flatMap((r) => [`order_number.eq.${r}`, `invoice_number.eq.${r}`])
        .join(',');
      if (orClauses) {
        const { data: byOrdNum } = await supabase
          .from(tableName)
          .select('*')
          .or(orClauses)
          .limit(1)
          .maybeSingle();
        if (byOrdNum) return byOrdNum;
      }

      // Fallback: scoped query by buyer_id or shop_id matching id prefix, reference inside items, or amount
      let q = supabase.from(tableName).select('*');
      if (shopId && isValidUuid(shopId)) {
        q = q.eq('shop_id', shopId);
      } else if (userId && isValidUuid(userId)) {
        q = q.or(`buyer_id.eq.${userId},seller_id.eq.${userId}`);
      }
      const { data: candidates } = await q.order('created_at', { ascending: false }).limit(50);
      if (Array.isArray(candidates) && candidates.length > 0) {
        const refSetUpper = new Set(candidateRefs.map((r) => r.toUpperCase()));
        const prefixHit = candidates.find((r: any) => {
          const rid = String(r.id || '').toLowerCase();
          const ordNum = String(r.order_number || '').trim().toUpperCase();
          const invNum = String(r.invoice_number || '').trim().toUpperCase();
          if (ordNum && refSetUpper.has(ordNum)) return true;
          if (invNum && refSetUpper.has(invNum)) return true;
          if (shortPrefix && shortPrefix.length >= 4 && rid.startsWith(shortPrefix)) return true;
          if (
            Array.isArray(r.items) &&
            r.items.some((it: any) => {
              const itRef = String(it?.reference || '').trim().toUpperCase();
              const itInv = String(it?.invoice_number || '').trim().toUpperCase();
              return (itRef && refSetUpper.has(itRef)) || (itInv && refSetUpper.has(itInv));
            })
          ) {
            return true;
          }
          return false;
        });
        if (prefixHit) return prefixHit;

        if (amount && amount > 0 && /^ORD-/i.test(cleanRef)) {
          const amtHit = candidates.find(
            (r: any) =>
              Math.abs(safeAmount(r.total_amount ?? r.escrow_amount ?? r.total, 0) - amount) < 1
          );
          if (amtHit) return amtHit;
        }
      }
    }
  } catch {
    // ignore missing table/column errors cleanly
  }
  return null;
}

export async function normalizeOrderRowToShopInvoice(order: any): Promise<ShopInvoice> {
  const rawItems = Array.isArray(order.items) ? order.items : [];
  const firstMeta = rawItems[0] || {};
  const totalAmount = safeAmount(
    order.total_amount ?? order.escrow_amount ?? order.total,
    0
  );

  const items: InvoiceLineItem[] =
    rawItems.length > 0
      ? rawItems.map((it: any, idx: number) => {
          const qty = safeQuantity(it?.quantity ?? it?.qty ?? order.quantity, 1);
          const rate = safeAmount(it?.price ?? it?.rate ?? order.unit_price, totalAmount);
          return {
            id: String(it?.id || `ord_item_${idx}`),
            productId: it?.product_id ?? it?.productId ?? null,
            name: String(it?.name || it?.product_name || order.product_name || 'Shop Item'),
            unit: it?.unit ? String(it.unit) : 'Pcs',
            description: it?.variation || it?.description ? String(it?.variation || it?.description) : '',
            image: it?.image || order.product_image || null,
            qty,
            rate,
            total: safeAmount(it?.total, qty * rate),
          };
        })
      : [
          {
            id: 'ord_item_0',
            productId: null,
            name: String(order.product_name || order.store_name || 'Shop Order Item'),
            unit: 'Pcs',
            description: '',
            image: order.product_image || null,
            qty: safeQuantity(order.quantity, 1),
            rate: safeAmount(order.unit_price, totalAmount),
            total: totalAmount,
          },
        ];

  const subtotal = items.reduce((s, it) => s + it.total, 0);
  const deliveryFee = Math.max(0, totalAmount - subtotal);

  const rawStatus = String(order.status || '').trim().toLowerCase();
  const isCancelled = isCancelledOrderStatus(order.status, order.escrow_status);
  const isCompleted =
    !isCancelled &&
    (order.escrow_claimed === true ||
      order.is_claimed === true ||
      rawStatus === 'claimed' ||
      rawStatus === 'delivered' ||
      rawStatus === 'completed' ||
      rawStatus === 'released' ||
      rawStatus === 'paid');

  let buyerName =
    order.customer_name ||
    order.buyer_name ||
    firstMeta.buyer_name ||
    '';
  let buyerPhone =
    order.buyer_phone ||
    firstMeta.buyer_phone ||
    '';
  const buyerAddress =
    firstMeta.delivery_address ||
    firstMeta.delivery_location ||
    '';

  const buyerId = order.buyer_id || order.user_id || order.customer_id || null;
  if ((!buyerName || !buyerPhone) && buyerId && isValidUuid(String(buyerId))) {
    try {
      const { data: buyerUser } = await supabase
        .from('users')
        .select('full_name, phone')
        .eq('id', String(buyerId))
        .maybeSingle();
      if (buyerUser) {
        if (!buyerName && buyerUser.full_name) buyerName = String(buyerUser.full_name);
        if (!buyerPhone && buyerUser.phone) buyerPhone = String(buyerUser.phone);
      }
    } catch {
      // ignore
    }
  }

  const liveShop = await fetchLiveShopDetailsForInvoice({
    shopId: order.shop_id ? String(order.shop_id) : null,
    sellerId: order.seller_id || order.merchant_id ? String(order.seller_id || order.merchant_id) : null,
    shopName: order.store_name || firstMeta.shop_name || null,
  });

  const orderNo =
    order.invoice_number ||
    order.order_number ||
    `ORD-${String(order.id).slice(0, 8).toUpperCase()}`;

  const escrowCode =
    order.escrow_code ||
    order.escrow_secret_key ||
    order.secret_key ||
    firstMeta.secret_key ||
    null;

  const resolvedOrderDeliveryOption = normalizeDeliveryOption(
    order.deliveryOption ??
      order.delivery_option ??
      order.delivery_type ??
      firstMeta.deliveryOption ??
      firstMeta.delivery_option,
    deliveryFee
  );

  return {
    id: String(order.id),
    invoice_number: String(orderNo),
    shop_id: liveShop?.id || (order.shop_id ? String(order.shop_id) : null),
    seller_id: order.seller_id || order.merchant_id ? String(order.seller_id || order.merchant_id) : null,
    buyer_id: buyerId ? String(buyerId) : null,
    created_by: buyerId ? String(buyerId) : null,
    shop_name: liveShop?.name || order.store_name || firstMeta.shop_name || 'Naznet Market Shop',
    shop_phone: liveShop?.phone || '',
    shop_logo_url: liveShop?.logoUrl || null,
    shop_location: liveShop?.location || firstMeta.delivery_location || 'Naznet Verified Market',
    buyer_name: buyerName || 'Customer',
    buyer_phone: buyerPhone || '',
    buyer_address: buyerAddress || '',
    customer_state: order.customer_state || firstMeta.customer_state || undefined,
    items,
    subtotal: subtotal > 0 ? subtotal : totalAmount,
    discount: 0,
    deliveryOption: resolvedOrderDeliveryOption,
    delivery_option: resolvedOrderDeliveryOption,
    delivery_type: resolvedOrderDeliveryOption,
    delivery_fee: deliveryFee,
    deliveryFee,
    delivery_breakdown: Array.isArray(order.delivery_breakdown)
      ? order.delivery_breakdown
      : Array.isArray(firstMeta.delivery_breakdown)
      ? firstMeta.delivery_breakdown
      : undefined,
    rider_info: order.rider_info || firstMeta.rider_info || null,
    grand_total: totalAmount > 0 ? totalAmount : subtotal,
    amount_paid: totalAmount > 0 ? totalAmount : subtotal,
    balance_due: 0,
    payment_method: 'escrow',
    status: isCancelled ? 'CANCELLED' : isCompleted ? 'completed' : 'pending_escrow',
    escrow_code: isCancelled ? null : escrowCode ? String(escrowCode) : null,
    escrow_status: isCancelled ? 'refunded' : isCompleted ? 'released' : 'pending',
    escrow_claimed: isCancelled ? false : Boolean(isCompleted),
    escrow_claimed_at: isCancelled
      ? null
      : order.escrow_claimed_at || order.claimed_at
      ? String(order.escrow_claimed_at || order.claimed_at)
      : null,
    created_at: String(order.created_at || new Date().toISOString()),
  };
}

export async function fetchShopOrderAsInvoiceFromSupabase(params: {
  orderId?: string | null;
  reference?: string | null;
  shopId?: string | null;
  userId?: string | null;
  fallbackTx?: {
    id?: string | number;
    title?: string;
    service?: string;
    details?: string;
    amount?: number;
    status?: string;
    reference?: string;
    shopId?: string | null;
    shopName?: string;
    shopLogoUrl?: string | null;
    buyerName?: string;
    orderRole?: 'buyer' | 'seller';
    timestamp?: string | number;
    createdAt?: string;
  };
}): Promise<ShopInvoice | null> {
  const { orderId, reference, shopId, userId, fallbackTx } = params;

  const lookupParams = {
    orderId,
    reference: reference || fallbackTx?.reference,
    shopId: shopId || fallbackTx?.shopId,
    userId,
    amount: fallbackTx?.amount,
  };

  let row = await findOrderRowInTable('orders', lookupParams);
  if (!row) {
    row = await findOrderRowInTable('shop_orders', lookupParams);
  }

  if (row) {
    return normalizeOrderRowToShopInvoice(row);
  }

  // Also check if a linked invoice exists by INV-reference
  if (reference) {
    const cleanInv = String(reference).startsWith('INV-') ? reference : `INV-${reference}`;
    const { data: linkedInv } = await supabase
      .from('invoices')
      .select('*')
      .eq('invoice_number', cleanInv)
      .limit(1)
      .maybeSingle();
    if (linkedInv) {
      const enriched = await enrichInvoicesWithShopDetails([mapInvoiceRow(linkedInv)]);
      if (enriched[0]) return enriched[0];
    }
  }

  // Fallback: synthesize normalized receipt from transaction record so it NEVER opens blank/Not Found
  if (fallbackTx) {
    const liveShop = await fetchLiveShopDetailsForInvoice({
      shopId: fallbackTx.shopId || null,
      shopName: fallbackTx.shopName || fallbackTx.service || null,
    });
    const stLower = String(fallbackTx.status || '').toLowerCase();
    const isCancelled =
      isCancelledOrderStatus(fallbackTx.status) ||
      stLower.includes('cancel') ||
      stLower.includes('refund');
    const isCompleted =
      !isCancelled &&
      (stLower === 'successful' || stLower === 'completed' || stLower === 'paid' || stLower === 'claimed');
    const amt = safeAmount(fallbackTx.amount, 0);
    return {
      id: String(orderId || fallbackTx.id || Date.now()),
      invoice_number: String(
        fallbackTx.reference ||
          (orderId ? `ORD-${String(orderId).slice(0, 8).toUpperCase()}` : `ORD-${String(fallbackTx.id).slice(0, 8)}`)
      ),
      shop_id: liveShop?.id || fallbackTx.shopId || null,
      seller_id: null,
      buyer_id: null,
      shop_name: liveShop?.name || fallbackTx.shopName || fallbackTx.service || 'Naznet Market Shop',
      shop_phone: liveShop?.phone || '',
      shop_logo_url: liveShop?.logoUrl || fallbackTx.shopLogoUrl || null,
      shop_location: liveShop?.location || 'Naznet Verified Market',
      buyer_name: fallbackTx.buyerName || 'Customer',
      buyer_phone: '',
      items: [
        {
          id: 'tx_order_0',
          name: fallbackTx.details || fallbackTx.title || 'Shop Order',
          unit: 'Pcs',
          qty: 1,
          rate: amt,
          total: amt,
        },
      ],
      subtotal: amt,
      discount: 0,
      delivery_type: 'pickup',
      delivery_fee: 0,
      grand_total: amt,
      amount_paid: amt,
      balance_due: 0,
      payment_method: 'escrow',
      status: isCancelled ? 'CANCELLED' : isCompleted ? 'completed' : 'pending_escrow',
      escrow_status: isCancelled ? 'refunded' : isCompleted ? 'released' : 'pending',
      escrow_claimed: isCancelled ? false : isCompleted,
      escrow_code: null,
      created_at: fallbackTx.createdAt
        ? String(fallbackTx.createdAt)
        : fallbackTx.timestamp
        ? new Date(fallbackTx.timestamp).toISOString()
        : new Date().toISOString(),
    };
  }

  return null;
}

export async function fetchInvoiceByIdOrNumberFromSupabase(params: {
  invoiceId?: string | null;
  invoiceNumber?: string | null;
}): Promise<ShopInvoice | null> {
  const { invoiceId, invoiceNumber } = params;
  let resolvedInvoice: ShopInvoice | null = null;
  let dbInvoiceRowId: string | null = null;

  if (invoiceId && isValidUuid(invoiceId)) {
    const { data, error } = await supabase
      .from('invoices')
      .select('*')
      .eq('id', invoiceId)
      .maybeSingle();
    if (!error && data) {
      invoicesTableMissing = false;
      dbInvoiceRowId = String(data.id);
      const enriched = await enrichInvoicesWithShopDetails([mapInvoiceRow(data)]);
      resolvedInvoice = enriched[0] || null;
    }
  }
  if (!resolvedInvoice && invoiceNumber) {
    const { data, error } = await supabase
      .from('invoices')
      .select('*')
      .eq('invoice_number', String(invoiceNumber).trim())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error && data) {
      invoicesTableMissing = false;
      dbInvoiceRowId = String(data.id);
      const enriched = await enrichInvoicesWithShopDetails([mapInvoiceRow(data)]);
      resolvedInvoice = enriched[0] || null;
    }
  }

  // ALWAYS cross-check live status from PocketBase `orders` collection so cancelled/completed
  // orders NEVER display stale cached PENDING ESCROW invoice data.
  const liveOrder = await findOrderRowInTable('orders', {
    orderId: invoiceId && isValidUuid(invoiceId) ? invoiceId : null,
    reference: invoiceNumber || resolvedInvoice?.invoice_number || resolvedInvoice?.ref_no || null,
    shopId: resolvedInvoice?.shop_id || null,
    userId: resolvedInvoice?.buyer_id || resolvedInvoice?.seller_id || null,
  });

  if (liveOrder) {
    const liveOrdCancelled = isCancelledOrderStatus(liveOrder.status, liveOrder.escrow_status);
    const liveOrdRawStatus = String(liveOrder.status || '').trim().toLowerCase();
    const liveOrdCompleted =
      !liveOrdCancelled &&
      (liveOrder.escrow_claimed === true ||
        liveOrder.is_claimed === true ||
        liveOrdRawStatus === 'completed' ||
        liveOrdRawStatus === 'claimed' ||
        liveOrdRawStatus === 'delivered');

    if (resolvedInvoice) {
      if (liveOrdCancelled && !isCancelledOrderStatus(resolvedInvoice.status, resolvedInvoice.escrow_status)) {
        // Self-heal stale invoice row in PocketBase & localStorage
        if (dbInvoiceRowId) {
          void (async () => {
            try {
              const { error } = await supabase
                .from('invoices')
                .update({ status: 'CANCELLED', escrow_status: 'refunded', balance_due: 0 })
                .eq('id', dbInvoiceRowId);
              if (error) {
                await supabase
                  .from('invoices')
                  .update({ status: 'cancelled', escrow_status: 'refunded', balance_due: 0 })
                  .eq('id', dbInvoiceRowId);
              }
            } catch {
              // non-blocking self-heal
            }
          })();
        }
        resolvedInvoice = {
          ...resolvedInvoice,
          status: 'CANCELLED',
          escrow_status: 'refunded',
          escrow_claimed: false,
          escrow_code: null,
          balance_due: 0,
        };
      } else if (liveOrdCompleted && !resolvedInvoice.escrow_claimed && resolvedInvoice.status !== 'completed') {
        resolvedInvoice = {
          ...resolvedInvoice,
          status: 'completed',
          escrow_status: 'released',
          escrow_claimed: true,
          escrow_claimed_at: liveOrder.claimed_at || liveOrder.escrow_claimed_at || resolvedInvoice.escrow_claimed_at,
          balance_due: 0,
        };
      }
      return resolvedInvoice;
    }

    return normalizeOrderRowToShopInvoice(liveOrder);
  }

  if (resolvedInvoice) {
    if (isCancelledOrderStatus(resolvedInvoice.status, resolvedInvoice.escrow_status)) {
      return {
        ...resolvedInvoice,
        status: 'CANCELLED',
        escrow_status: 'refunded',
        escrow_claimed: false,
        escrow_code: null,
        balance_due: 0,
      };
    }
    return resolvedInvoice;
  }

  // Fallback: check shop_orders when refreshing a Shop Order receipt
  if (invoiceId && isValidUuid(invoiceId)) {
    const ordInv = await fetchShopOrderAsInvoiceFromSupabase({
      orderId: invoiceId,
      reference: invoiceNumber,
    });
    if (ordInv) return ordInv;
  }

  const local = readLocalInvoicesFallback().find(
    (r) =>
      (invoiceId && r.id === invoiceId) ||
      (invoiceNumber && r.invoice_number === invoiceNumber)
  );
  if (local && isCancelledOrderStatus(local.status, local.escrow_status)) {
    return {
      ...local,
      status: 'CANCELLED',
      escrow_status: 'refunded',
      escrow_claimed: false,
      escrow_code: null,
      balance_due: 0,
    };
  }
  return local || null;
}

export async function fetchShopCustomersForPicker(
  shopId?: string | null
): Promise<ShopCustomerOption[]> {
  const byKey = new Map<string, ShopCustomerOption>();

  // 1. Saved local shop customers
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`${CUSTOMERS_STORAGE_KEY}_${shopId || 'all'}`);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          list.forEach((c: any) => {
            if (c?.name && String(c.name).toLowerCase() !== 'walk-in-customer') {
              const key = `${String(c.name).toLowerCase()}_${String(c.phone || '')}`;
              byKey.set(key, {
                id: String(c.id || key),
                name: String(c.name),
                phone: String(c.phone || ''),
                address: c.address ? String(c.address) : '',
              });
            }
          });
        }
      }
    }
  } catch {
    // ignore
  }

  // 2. Past invoices for this shop
  if (shopId && isValidUuid(shopId) && !invoicesTableMissing) {
    try {
      const { data } = await supabase
        .from('invoices')
        .select('id, buyer_name, buyer_phone, buyer_address')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(50);

      (data || []).forEach((row: any) => {
        const name = String(row?.buyer_name || '').trim();
        const phone = String(row?.buyer_phone || '').trim();
        if (!name || name.toLowerCase() === 'walk-in-customer') return;
        const key = `${name.toLowerCase()}_${phone}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            id: String(row.id || key),
            name,
            phone,
            address: row?.buyer_address ? String(row.buyer_address) : '',
          });
        }
      });
    } catch {
      // ignore
    }
  }

  // 3. Past shop orders
  if (shopId && isValidUuid(shopId)) {
    try {
      const { data } = await supabase
        .from('orders')
        .select('id, customer_name, buyer_phone')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false })
        .limit(30);

      (data || []).forEach((row: any) => {
        const name = String(row?.customer_name || '').trim();
        const phone = String(row?.buyer_phone || '').trim();
        if (!name || name.toLowerCase() === 'walk-in-customer') return;
        const key = `${name.toLowerCase()}_${phone}`;
        if (!byKey.has(key)) {
          byKey.set(key, {
            id: String(row.id || key),
            name,
            phone,
            address: '',
          });
        }
      });
    } catch {
      // ignore
    }
  }

  return Array.from(byKey.values());
}

export function saveShopCustomerLocally(
  shopId: string | null | undefined,
  customer: ShopCustomerOption
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const storageKey = `${CUSTOMERS_STORAGE_KEY}_${shopId || 'all'}`;
    const raw = localStorage.getItem(storageKey);
    const existing: ShopCustomerOption[] = raw ? JSON.parse(raw) : [];
    const filtered = Array.isArray(existing)
      ? existing.filter(
          (c) =>
            !(
              c.name.toLowerCase() === customer.name.toLowerCase() &&
              (c.phone || '') === (customer.phone || '')
            )
        )
      : [];
    localStorage.setItem(storageKey, JSON.stringify([customer, ...filtered].slice(0, 100)));
  } catch {
    // ignore
  }
}

export async function markInvoicePaidInSupabase(
  invoiceId: string,
  grandTotal: number
): Promise<{ success: boolean; error?: string }> {
  if (!invoicesTableMissing && isValidUuid(invoiceId)) {
    const { error } = await supabase
      .from('invoices')
      .update({
        amount_paid: grandTotal,
        balance_due: 0,
        status: 'paid',
      })
      .eq('id', invoiceId);
    if (!error) return { success: true };
    if (!isMissingInvoicesTable(error)) {
      return { success: false, error: error.message };
    }
  }

  const list = readLocalInvoicesFallback().map((r) =>
    r.id === invoiceId ? { ...r, amount_paid: grandTotal, balance_due: 0, status: 'paid' } : r
  );
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(INVOICES_FALLBACK_KEY, JSON.stringify(list));
  }
  return { success: true };
}

export async function deleteInvoiceFromSupabase(
  invoiceId: string
): Promise<{ success: boolean; error?: string }> {
  let deletedInv: ShopInvoice | null = null;
  const localHit = readLocalInvoicesFallback().find((r) => r.id === invoiceId) || null;
  if (localHit) deletedInv = localHit;

  if (!invoicesTableMissing && isValidUuid(invoiceId)) {
    try {
      const { data: existingRow } = await supabase
        .from('invoices')
        .select('*')
        .eq('id', invoiceId)
        .maybeSingle();
      if (existingRow) {
        deletedInv = mapInvoiceRow(existingRow);
      }
    } catch {
      // ignore pre-delete lookup note
    }
  }

  deleteLocalInvoiceFallback(invoiceId);
  if (!invoicesTableMissing && isValidUuid(invoiceId)) {
    const { error } = await supabase.from('invoices').delete().eq('id', invoiceId);
    if (error && !isMissingInvoicesTable(error)) {
      return { success: false, error: error.message };
    }
  }

  // If this was a Pending Escrow invoice (not yet completed), immediately release its reserved stock
  if (
    deletedInv &&
    !deletedInv.escrow_claimed &&
    (deletedInv.status === 'pending_escrow' || deletedInv.escrow_status === 'pending')
  ) {
    await releaseReservedStockForCancelledOrder({
      shopId: deletedInv.shop_id || null,
      reference: deletedInv.invoice_number,
      altReferences: [deletedInv.id],
      referenceType: 'invoice',
      items: Array.isArray(deletedInv.items) ? deletedInv.items : [],
    }).catch(() => {});
  }

  return { success: true };
}

export function formatNigeriaPhoneWa(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234')) return digits;
  if (digits.startsWith('0')) return `234${digits.slice(1)}`;
  return `234${digits}`;
}

export function buildInvoiceWhatsAppUrl(
  invoice: ShopInvoice,
  fallbackShopPhone?: string,
  includeEscrowCode = false
): string {
  const displayDate = formatInvoiceDateDisplay(invoice.invoice_date || invoice.created_at);
  const isCancelled = isCancelledOrderStatus(invoice.status, invoice.escrow_status);
  const isCompleted =
    !isCancelled &&
    (invoice.escrow_claimed === true ||
      invoice.escrow_status === 'released' ||
      invoice.status === 'completed' ||
      invoice.status === 'paid');
  const isPendingEscrow =
    !isCancelled &&
    !isCompleted &&
    (invoice.status === 'pending_escrow' ||
      (invoice.escrow_status === 'pending' && Boolean(invoice.escrow_code)));

  const lines = [
    `*INVOICE - ${invoice.shop_name || 'Naznet Verified Shop'}*`,
    `Invoice No: *${invoice.invoice_number}*${isCancelled ? ' [CANCELLED - REFUNDED]' : ''}`,
    invoice.ref_no ? `Ref No: ${invoice.ref_no}` : '',
    `Date: ${displayDate}`,
    invoice.due_date ? `Due Date: ${formatInvoiceDateDisplay(invoice.due_date)}` : '',
    ``,
    `*Bill To:* ${invoice.buyer_name}${invoice.buyer_phone ? ` (${invoice.buyer_phone})` : ''}`,
    invoice.buyer_address ? `Address: ${invoice.buyer_address}` : '',
    ``,
    `*Items:*`,
    ...invoice.items.map(
      (it, idx) =>
        `${idx + 1}. ${it.name}${it.description ? ` (${it.description})` : ''} — ${it.qty.toFixed(2)} ${it.unit || 'Pcs'} x ₦ ${it.rate.toLocaleString('en-NG', { minimumFractionDigits: 2 })} = ₦ ${it.total.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
    ),
    ``,
    `Subtotal (Items): ${formatNaira(invoice.subtotal)}`,
    safeAmount(invoice.tax_amount, 0) > 0
      ? `Tax (${invoice.tax_percent || 0}%): +${formatNaira(safeAmount(invoice.tax_amount, 0))}`
      : '',
    `Delivery Option: ${DELIVERY_OPTION_SHORT_LABELS[normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee)]}`,
    normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'naznet_delivery' &&
    safeAmount(invoice.delivery_fee, 0) > 0
      ? `Delivery (${formatDeliveryScopeLabel(invoice.delivery_scope ?? invoice.delivery_breakdown?.[0]?.scope)}): ${formatNaira(invoice.delivery_fee)}`
      : `Delivery: ${
          normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'shop_rider'
            ? '₦0 (Contact Shop Rider - Pay Directly)'
            : 'FREE (Pickup Yourself)'
        }`,
    normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'pickup'
      ? `Pickup Notice: ${PICKUP_RECEIPT_NOTICE}`
      : '',
    invoice.round_off ? `Round Off: ${invoice.round_off >= 0 ? '+' : ''}${formatNaira(invoice.round_off)}` : '',
    resolveRecordBuyerFee(invoice) > 0 ? `Buyer Fee: ${formatNaira(resolveRecordBuyerFee(invoice))}` : '',
    `*Total Paid / GRAND TOTAL: ${formatNaira(invoice.grand_total)}*`,
    normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'naznet_delivery' &&
    safeAmount(invoice.delivery_fee, 0) > 0
      ? `Shop will receive: ${formatNaira(Math.max(0, safeAmount(invoice.grand_total, 0) - safeAmount(invoice.delivery_fee, 0) - resolveRecordBuyerFee(invoice)))}`
      : '',
    normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'naznet_delivery' &&
    safeAmount(invoice.delivery_fee, 0) > 0
      ? `Naznet Delivery Earnings: ${formatNaira(invoice.delivery_fee)}`
      : '',
    isCancelled
      ? `BALANCE DUE: *₦0 - REFUNDED TO BUYER*`
      : isCompleted
      ? `BALANCE DUE: *₦0.00* (RELEASED ✓)`
      : isPendingEscrow
      ? `BALANCE DUE: *₦0.00* (HELD IN ESCROW 🛡️)`
      : `BALANCE DUE: *${formatNaira(invoice.balance_due)}*`,
    isCancelled
      ? `Amount Refunded: *₦${Number(invoice.grand_total).toLocaleString('en-NG')} to Buyer Wallet*`
      : '',
    isCompleted && (invoice.escrow_claimed_at || invoice.created_at)
      ? `Completed On: ${new Date(invoice.escrow_claimed_at || invoice.created_at).toLocaleString('en-NG', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}`
      : '',
    isCompleted && invoice.escrow_code
      ? `Escrow Code: *${invoice.escrow_code} ✓ Verified*`
      : '',
    !isCancelled && includeEscrowCode && invoice.escrow_code && isPendingEscrow
      ? `*ESCROW RELEASE CODE: ${invoice.escrow_code}* (Share with seller ONLY after receiving your goods)`
      : '',
    isCancelled
      ? `Cancelled - Money Returned to Buyer`
      : isCompleted
      ? `Completed ✓ - Goods Delivered + Payment Released - Protected by Naznet Escrow`
      : `100% Escrow Protected - Your money is safe until you confirm delivery`,
    invoice.terms ? `Terms: ${invoice.terms}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const waTarget = formatNigeriaPhoneWa(invoice.buyer_phone || fallbackShopPhone || invoice.shop_phone);
  return waTarget
    ? `https://wa.me/${waTarget}?text=${encodeURIComponent(lines)}`
    : `https://wa.me/?text=${encodeURIComponent(lines)}`;
}

export function buildEscrowCodeWhatsAppUrl(
  invoice: ShopInvoice,
  escrowCode: string,
  sellerPhone?: string
): string {
  const targetPhone = formatNigeriaPhoneWa(sellerPhone || invoice.shop_phone);
  const message = [
    `*NAZNET ESCROW RELEASE CODE*`,
    `Shop: *${invoice.shop_name || 'Naznet Market Shop'}*`,
    `Invoice: *${invoice.invoice_number}*`,
    `Amount Held in Escrow: *₦${Number(invoice.grand_total).toLocaleString('en-NG')}*`,
    ``,
    `My 6-Digit Escrow Code: *${escrowCode}*`,
    `Please enter this code in My Shop > Orders > Invoices to release your funds now that goods are delivered.`,
  ].join('\n');

  return targetPhone
    ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

// ============================================================================
// REAL MAIN WALLET ESCROW PAYMENT & 6-DIGIT CODE RELEASE ENGINE
// ============================================================================

export async function fetchBuyerMainWalletBalance(
  userIdOrPhone: string
): Promise<{
  resolvedUserId: string | null;
  balance: number;
  hasWalletsTable: boolean;
  hasWalletRow: boolean;
  userPhone?: string;
}> {
  if (!userIdOrPhone) {
    return { resolvedUserId: null, balance: 0, hasWalletsTable: false, hasWalletRow: false };
  }

  let resolvedUuid: string | null = isValidUuid(userIdOrPhone) ? userIdOrPhone : null;
  let userRow: any = null;

  if (resolvedUuid) {
    const { data } = await supabase
      .from('users')
      .select('id, phone, wallet_balance')
      .eq('id', resolvedUuid)
      .maybeSingle();
    userRow = data;
  } else {
    const clean = String(userIdOrPhone).trim();
    const { data } = await supabase
      .from('users')
      .select('id, phone, wallet_balance')
      .or(`phone.eq.${clean},email.eq.${clean.toLowerCase()}`)
      .maybeSingle();
    if (data?.id) {
      resolvedUuid = String(data.id);
      userRow = data;
    }
  }

  if (!resolvedUuid) {
    return { resolvedUserId: null, balance: 0, hasWalletsTable: false, hasWalletRow: false };
  }

  // 1. Check public.wallets if table exists in Supabase
  let hasWalletsTable = false;
  let hasWalletRow = false;
  let walletsBalance: number | null = null;
  try {
    const { data: walletRow, error: wErr } = await supabase
      .from('wallets')
      .select('balance')
      .eq('user_id', resolvedUuid)
      .maybeSingle();

    if (!wErr) {
      hasWalletsTable = true;
      if (walletRow && walletRow.balance !== undefined && walletRow.balance !== null) {
        hasWalletRow = true;
        walletsBalance = Math.max(0, Number(walletRow.balance) || 0);
      }
    }
  } catch {
    hasWalletsTable = false;
  }

  const calcBalance = await fetchUserCalculatedBalance(resolvedUuid);
  const userColBal = Math.max(0, Number(userRow?.wallet_balance ?? 0) || 0);

  // Use wallets.balance when present and synced, else authoritative calculated balance (or users.wallet_balance)
  const effectiveBalance =
    hasWalletRow && walletsBalance !== null && (walletsBalance > 0 || calcBalance === 0)
      ? walletsBalance
      : calcBalance > 0
      ? calcBalance
      : userColBal;

  return {
    resolvedUserId: resolvedUuid,
    balance: effectiveBalance,
    hasWalletsTable,
    hasWalletRow,
    userPhone: userRow?.phone ? String(userRow.phone) : undefined,
  };
}

export interface PayInvoiceWithWalletResult {
  success: boolean;
  insufficientBalance?: boolean;
  currentBalance?: number;
  neededAmount?: number;
  newBuyerBalance?: number;
  escrowCode?: string;
  invoice?: ShopInvoice;
  tableMissing?: boolean;
  error?: string;
}

export async function payInvoiceWithMainWalletEscrow(params: {
  buyerUserId: string;
  buyerPhone?: string;
  buyerName: string;
  buyerAddress?: string;
  customerState?: string;
  existingInvoiceId?: string | null;
  invoiceNumber: string;
  shop: {
    shopId?: string | null;
    name: string;
    ownerId?: string | null;
    logoUrl?: string | null;
    phone?: string | null;
    location?: string;
  };
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  deliveryOption?: InvoiceDeliveryOption;
  deliveryType: 'pickup' | 'delivery' | 'naznet_delivery' | 'shop_rider';
  deliveryScope?: DeliveryScope;
  deliveryFee: number;
  buyerFee?: number;
  deliveryBreakdown?: DeliveryFeeBreakdownItem[];
  riderInfo?: InvoiceRiderInfo | null;
  grandTotal: number;
  paymentMethod: string;
  note?: string;
}): Promise<PayInvoiceWithWalletResult> {
  const {
    buyerUserId,
    buyerPhone,
    buyerName,
    buyerAddress,
    customerState,
    existingInvoiceId,
    invoiceNumber,
    shop,
    items,
    subtotal,
    discount,
    deliveryOption,
    deliveryType,
    deliveryScope,
    deliveryFee,
    buyerFee,
    deliveryBreakdown,
    riderInfo,
    grandTotal,
    paymentMethod,
    note,
  } = params;

  const resolvedDeliveryOption = normalizeDeliveryOption(deliveryOption ?? deliveryType, deliveryFee);
  const resolvedDeliveryScope: DeliveryScope | undefined =
    deliveryScope || deliveryBreakdown?.[0]?.scope || undefined;
  const resolvedDeliveryFee =
    resolvedDeliveryOption === 'naznet_delivery' ? safeAmount(deliveryFee, 0) : 0;
  const resolvedBuyerFee = safeAmount(buyerFee, 0);

  const normalizedMethod = String(paymentMethod || 'escrow').trim().toLowerCase();
  if (normalizedMethod !== 'escrow' && normalizedMethod !== 'escrow protected') {
    return { success: false, error: 'Only Escrow Protected payments are allowed.' };
  }

  const cleanTotal = safeAmount(grandTotal, 0);
  if (cleanTotal <= 0) {
    return { success: false, error: 'Invoice total must be greater than ₦0.' };
  }
  // PAYMENT SPLIT:
  // - Items Subtotal (cleanTotal - resolvedDeliveryFee - resolvedBuyerFee) -> Goes to SHOP ESCROW (Seller fee NOT deducted until Claim!)
  // - Naznet Delivery Fee (resolvedDeliveryFee) -> Goes to NAZNET ADMIN WALLET (`naznet_earnings`)
  // - Buyer Service Fee (resolvedBuyerFee) -> Goes to NAZNET EARNINGS, NOT Seller
  const shopEscrowSubtotal = Math.max(0, cleanTotal - resolvedDeliveryFee - resolvedBuyerFee);

  const walletInfo = await fetchBuyerMainWalletBalance(buyerUserId);
  if (!walletInfo.resolvedUserId) {
    return { success: false, error: 'Please login to your Naznet account to pay with Main Wallet.' };
  }

  const resolvedBuyerUuid = walletInfo.resolvedUserId;

  // BACKEND / DB BYPASS GUARD: Block self-purchase BEFORE touching buyer wallet
  const validShopId = shop.shopId && isValidUuid(shop.shopId) ? shop.shopId : null;
  const validSellerId = shop.ownerId && isValidUuid(shop.ownerId) ? shop.ownerId : null;
  const resolvedBuyerPhone = (buyerPhone || walletInfo.userPhone || '').trim();

  if (validSellerId && resolvedBuyerUuid === validSellerId) {
    return { success: false, error: SELF_INVOICE_ERROR_MESSAGE };
  }
  if (resolvedBuyerPhone && shop.phone && isSamePhone(resolvedBuyerPhone, shop.phone)) {
    return { success: false, error: SELF_INVOICE_ERROR_MESSAGE };
  }
  const liveShopForPay = await fetchLiveShopDetailsForInvoice({
    shopId: validShopId,
    sellerId: validSellerId,
    shopName: shop.name,
  });
  if (
    liveShopForPay &&
    ((liveShopForPay.ownerId && String(liveShopForPay.ownerId).trim() === resolvedBuyerUuid) ||
      (liveShopForPay.phone && resolvedBuyerPhone && isSamePhone(resolvedBuyerPhone, liveShopForPay.phone)))
  ) {
    return { success: false, error: SELF_INVOICE_ERROR_MESSAGE };
  }

  const freezeCheck = await fetchUserFreezeStatusFromSupabase(resolvedBuyerUuid);
  if (freezeCheck.isFrozen) {
    return {
      success: false,
      error: `Account Frozen: ${freezeCheck.frozenReason || 'Purchases disabled while account is frozen.'}`,
    };
  }

  // Verify live available_stock (= stock - reserved_stock) BEFORE debiting Buyer's Main Wallet
  const stockCheck = await checkLiveProductsStockAvailability(
    items.map((it) => ({
      productId: it.productId,
      name: it.name,
      qty: safeQuantity(it.qty, 1),
    }))
  );
  if (!stockCheck.ok) {
    return {
      success: false,
      error: stockCheck.errorMessage || 'Insufficient stock available for one or more items.',
    };
  }

  // Verify Main Wallet Balance
  if (walletInfo.balance < cleanTotal) {
    return {
      success: false,
      insufficientBalance: true,
      currentBalance: walletInfo.balance,
      neededAmount: cleanTotal,
      error: `Insufficient Balance - Your Main Wallet: ₦${walletInfo.balance.toLocaleString('en-NG')}, Needed: ₦${cleanTotal.toLocaleString('en-NG')}`,
    };
  }

  // Generate strict 6-digit numeric Escrow Code
  const escrowCode = String(Math.floor(100000 + Math.random() * 900000));
  const newBalanceBeforeCalc = Math.max(0, walletInfo.balance - cleanTotal);
  const nowIso = new Date().toISOString();

  // Trackers for clean rollback if any downstream step fails
  let walletsUpdated = false;
  let buyerTxId: string | null = null;
  let sellerShopSnapshotBefore: Record<string, any> | null = null;

  const rollbackBuyerDeduction = async () => {
    if (walletsUpdated && walletInfo.hasWalletsTable && walletInfo.hasWalletRow) {
      await supabase
        .from('wallets')
        .update({ balance: walletInfo.balance })
        .eq('user_id', resolvedBuyerUuid);
    }
    if (buyerTxId) {
      const { error: delErr } = await supabase.from('transactions').delete().eq('id', buyerTxId);
      if (delErr) {
        await supabase.from('transactions').update({ status: 'rolled_back' }).eq('id', buyerTxId);
      }
    }
    const restoredBal = await fetchUserCalculatedBalance(resolvedBuyerUuid);
    await supabase
      .from('users')
      .update({ wallet_balance: restoredBal })
      .eq('id', resolvedBuyerUuid);
    if (validShopId && sellerShopSnapshotBefore) {
      await updateShopRowSchemaAdaptive(validShopId, sellerShopSnapshotBefore).catch(() => {});
    }
  };

  try {
    // 1. Deduct from Buyer Main Wallet immediately (wallets table if present + transactions debit + users.wallet_balance)
    if (walletInfo.hasWalletsTable && walletInfo.hasWalletRow) {
      const { error: wUpdErr } = await supabase
        .from('wallets')
        .update({ balance: newBalanceBeforeCalc })
        .eq('user_id', resolvedBuyerUuid);
      if (wUpdErr) {
        return { success: false, error: `Wallet deduction failed: ${wUpdErr.message}` };
      }
      walletsUpdated = true;
    }

    const itemCountLabel = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
    const buyerDetails = `${shop.name} - Invoice ${invoiceNumber} (${itemCountLabel})`;

    const { data: buyerTxRow, error: buyerTxErr } = await supabase
      .from('transactions')
      .insert({
        user_id: resolvedBuyerUuid,
        user_phone: resolvedBuyerPhone || null,
        type: 'sale',
        service: 'Invoice Escrow Hold',
        details: buyerDetails,
        amount: cleanTotal,
        profit: 0,
        provider_cost: cleanTotal,
        status: 'completed',
        reference: invoiceNumber,
        created_at: nowIso,
      })
      .select('id')
      .single();

    if (buyerTxErr || !buyerTxRow?.id) {
      await rollbackBuyerDeduction();
      return {
        success: false,
        error: `Transaction failed: ${buyerTxErr?.message || 'Unable to debit wallet.'}`,
      };
    }
    buyerTxId = String(buyerTxRow.id);

    const calcAfterDeduction = await fetchUserCalculatedBalance(resolvedBuyerUuid);
    const finalBuyerBal =
      walletInfo.hasWalletRow && walletsUpdated ? newBalanceBeforeCalc : calcAfterDeduction;

    await supabase
      .from('users')
      .update({ wallet_balance: finalBuyerBal })
      .eq('id', resolvedBuyerUuid);

    // Log audit row in wallet_transactions (non-blocking if table doesn't exist yet)
    if (validShopId) {
      await insertWalletTransactionAtomic({
        shopId: validShopId,
        userId: resolvedBuyerUuid,
        orderId: invoiceNumber,
        type: 'invoice_escrow_hold',
        amount: -cleanTotal,
        balanceBefore: walletInfo.balance,
        balanceAfter: finalBuyerBal,
        description: `Invoice ${invoiceNumber} - Escrow Hold - ${shop.name}`,
      }).catch(() => {});
    }

    // 2. Save / Update Invoice in public.invoices with status = 'pending_escrow' + 6-digit escrow_code
    const invoiceSaveRes = await createInvoiceInSupabase({
      id: existingInvoiceId || undefined,
      invoice_number: invoiceNumber,
      shop_id: validShopId,
      seller_id: validSellerId,
      buyer_id: resolvedBuyerUuid,
      created_by: resolvedBuyerUuid,
      shop_name: shop.name,
      shop_phone: shop.phone || '',
      shop_logo_url: shop.logoUrl || null,
      shop_location: shop.location,
      buyer_name: buyerName.trim(),
      buyer_phone: resolvedBuyerPhone,
      buyer_address: (buyerAddress || '').trim(),
      customer_state: (customerState || '').trim() || undefined,
      items,
      subtotal,
      discount,
      deliveryOption: resolvedDeliveryOption,
      delivery_type: resolvedDeliveryOption,
      delivery_scope: resolvedDeliveryScope,
      delivery_fee: resolvedDeliveryFee,
      buyerFee: resolvedBuyerFee,
      buyer_fee: resolvedBuyerFee,
      sellerFee: 0,
      seller_fee: 0,
      naznetEarnings: resolvedBuyerFee,
      naznet_earnings: resolvedBuyerFee,
      delivery_breakdown: deliveryBreakdown,
      rider_info: riderInfo || null,
      grand_total: cleanTotal,
      amount_paid: cleanTotal,
      balance_due: 0,
      payment_method: 'escrow',
      note: (note || '').trim(),
      status: 'pending_escrow',
      escrow_code: escrowCode,
      escrow_status: 'pending',
      escrow_claimed: false,
    });

    if (!invoiceSaveRes.success || !invoiceSaveRes.invoice) {
      await rollbackBuyerDeduction();
      return {
        success: false,
        error: invoiceSaveRes.error || 'Could not save Escrow invoice.',
      };
    }

    // 3. Create linked Escrow Order in PocketBase `orders` (auto-generated 15-char id)
    const totalQty = items.reduce((s, it) => s + safeQuantity(it.qty, 1), 0);
    const primaryItem = items[0];
    const primaryRate = safeAmount(primaryItem?.rate, cleanTotal);

    const orderItemsPayload = items.map((it, idx) => ({
      product_id: it.productId || null,
      name: it.name,
      product_name: it.name,
      price: safeAmount(it.rate, 0),
      quantity: safeQuantity(it.qty, 1),
      unit: it.unit || 'Pcs',
      productType: it.productType || undefined,
      bagWeight: it.bagWeight || undefined,
      jerrycanSize: it.jerrycanSize || undefined,
      description: it.description || '',
      image: it.image || '',
      shop_id: validShopId,
      shop_name: shop.name,
      seller_id: validSellerId,
      buyer_id: resolvedBuyerUuid,
      buyer_name: buyerName.trim(),
      buyer_phone: resolvedBuyerPhone,
      invoice_number: invoiceNumber,
      secret_key: escrowCode,
      ...(idx === 0
        ? {
            deliveryOption: resolvedDeliveryOption,
            delivery_option: resolvedDeliveryOption,
            delivery_scope: resolvedDeliveryScope,
            deliveryFee: resolvedDeliveryFee,
            delivery_fee: resolvedDeliveryFee,
            buyerFee: resolvedBuyerFee,
            buyer_fee: resolvedBuyerFee,
            sellerFee: 0,
            seller_fee: 0,
            naznetEarnings: resolvedBuyerFee,
            naznet_earnings: resolvedBuyerFee,
            items_subtotal: shopEscrowSubtotal,
            shop_earnings: shopEscrowSubtotal,
            customer_state: (customerState || '').trim() || undefined,
            delivery_breakdown: deliveryBreakdown || undefined,
            rider_info: riderInfo || undefined,
          }
        : {}),
    }));

    const { data: insertedOrder, error: orderInsErr } = await insertOrderSchemaAdaptive({
      order_number: invoiceNumber,
      invoice_number: invoiceNumber,
      buyer_id: resolvedBuyerUuid,
      user_id: resolvedBuyerUuid,
      customer_id: resolvedBuyerUuid,
      seller_id: validSellerId,
      merchant_id: validSellerId,
      shop_id: validShopId,
      customer_name: buyerName.trim(),
      buyer_phone: resolvedBuyerPhone,
      customer_state: (customerState || '').trim() || null,
      store_name: shop.name,
      product_name: primaryItem?.name || `Invoice ${invoiceNumber}`,
      product_image: primaryItem?.image || null,
      quantity: safeQuantity(totalQty, 1),
      unit_price: primaryRate,
      secret_key: escrowCode,
      escrow_secret_key: escrowCode,
      escrow_code: escrowCode,
      escrow_claimed: false,
      deliveryOption: resolvedDeliveryOption,
      delivery_option: resolvedDeliveryOption,
      delivery_type: resolvedDeliveryOption,
      delivery_scope: resolvedDeliveryScope || null,
      deliveryFee: resolvedDeliveryFee,
      delivery_fee: resolvedDeliveryFee,
      buyerFee: resolvedBuyerFee,
      buyer_fee: resolvedBuyerFee,
      sellerFee: 0,
      seller_fee: 0,
      naznetEarnings: resolvedBuyerFee,
      naznet_earnings: resolvedBuyerFee,
      delivery_breakdown: deliveryBreakdown || null,
      rider_info: riderInfo || null,
      subtotal: shopEscrowSubtotal,
      items_subtotal: shopEscrowSubtotal,
      shop_earnings: shopEscrowSubtotal,
      total: cleanTotal,
      total_amount: cleanTotal,
      escrow_amount: shopEscrowSubtotal,
      status: 'pending_escrow',
      items: orderItemsPayload,
    });

    if (orderInsErr) {
      console.warn('Invoice escrow order insert warning:', orderInsErr.message);
    }

    const createdOrderId = insertedOrder?.id ? String(insertedOrder.id) : '';

    // 3b. INSTANTLY RESERVE STOCK so other buyers cannot oversell while this Escrow is pending
    try {
      await reserveStockForPendingOrder({
        shopId: validShopId,
        reference: invoiceNumber,
        altReferences: [invoiceSaveRes.invoice.id, createdOrderId].filter(Boolean),
        referenceType: 'invoice',
        items: items.map((it) => ({
          productId: it.productId,
          name: it.name,
          qty: safeQuantity(it.qty, 1),
        })),
      });
    } catch (reserveErr) {
      console.warn('Non-blocking invoice stock reservation note:', reserveErr);
    }

    // 4. Credit ONLY Seller's pending_escrow with ITEMS SUBTOTAL ONLY (NEVER Delivery Fee!)
    if (validShopId) {
      const { data: shopRow } = await supabase
        .from('shops')
        .select('*')
        .eq('id', validShopId)
        .maybeSingle();

      if (shopRow) {
        const prevPending = safeAmount(shopRow.pending_escrow ?? shopRow.pending_balance, 0);
        sellerShopSnapshotBefore = {
          pending_escrow: shopRow.pending_escrow ?? prevPending,
          pending_balance: shopRow.pending_balance ?? prevPending,
        };
        await updateShopRowSchemaAdaptive(validShopId, {
          pending_escrow: prevPending + shopEscrowSubtotal,
          pending_balance: prevPending + shopEscrowSubtotal,
        });
      }
    }

    // 4b. SPLIT NAZNET DELIVERY FEE IMMEDIATELY TO NAZNET ADMIN WALLET (`naznet_earnings`)
    if (resolvedDeliveryOption === 'naznet_delivery' && resolvedDeliveryFee > 0) {
      try {
        await recordNaznetDeliveryEarning({
          order: invoiceNumber,
          deliveryFee: resolvedDeliveryFee,
          deliveryOption: 'naznet_delivery',
          shop: validShopId || '',
          shopName: shop.name,
          customer: resolvedBuyerUuid,
          customerName: buyerName.trim(),
          itemsSubtotal: shopEscrowSubtotal,
          totalPaid: cleanTotal,
        });
      } catch (earningErr) {
        console.warn('Non-blocking Naznet delivery earnings log note:', earningErr);
      }
    }

    // 5. Record Pending Escrow transaction for Seller's Transaction History with ITEMS SUBTOTAL ONLY
    if (validSellerId && validSellerId !== resolvedBuyerUuid) {
      await supabase.from('transactions').insert({
        user_id: validSellerId,
        type: 'invoice_sale',
        service: 'Shop Invoice Sale',
        details:
          resolvedDeliveryFee > 0
            ? `Invoice ${invoiceNumber} - ${buyerName.trim()} (${itemCountLabel}) • Items ₦${shopEscrowSubtotal.toLocaleString('en-NG')} (Delivery ₦${resolvedDeliveryFee.toLocaleString('en-NG')} to Naznet)`
            : `Invoice ${invoiceNumber} - ${buyerName.trim()} (${itemCountLabel})`,
        amount: shopEscrowSubtotal,
        profit: 0,
        provider_cost: 0,
        status: 'pending_escrow',
        reference: `${invoiceNumber}-SELLER`,
        created_at: nowIso,
      });
    }

    // 6. Sync local wallet cache + notify listeners
    if (resolvedBuyerPhone || resolvedBuyerUuid) {
      updateUserBalance(resolvedBuyerPhone || resolvedBuyerUuid, finalBuyerBal);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
    }

    const enrichedInvoice: ShopInvoice = {
      ...invoiceSaveRes.invoice,
      escrow_code: escrowCode,
      escrow_status: 'pending',
      escrow_claimed: false,
      status: 'pending_escrow',
      amount_paid: cleanTotal,
      balance_due: 0,
      payment_method: 'escrow',
    };

    return {
      success: true,
      newBuyerBalance: finalBuyerBal,
      escrowCode,
      invoice: enrichedInvoice,
      tableMissing: invoiceSaveRes.tableMissing,
    };
  } catch (err: any) {
    await rollbackBuyerDeduction();
    return {
      success: false,
      error: err?.message || 'Escrow payment failed and was rolled back.',
    };
  }
}

export interface ClaimInvoiceEscrowResult {
  success: boolean;
  alreadyClaimed?: boolean;
  grossShopEarnings?: number;
  sellerFee?: number;
  buyerFee?: number;
  naznetEarnings?: number;
  amountCredited?: number;
  deliveryFeeToNaznet?: number;
  newAvailableBalance?: number;
  updatedInvoice?: ShopInvoice;
  message: string;
}

async function persistInvoiceReleasedStatusInSupabase(params: {
  invoiceId?: string | null;
  invoiceNumber?: string | null;
  releaseAmount: number;
  nowIso: string;
  escrowCode?: string | null;
  requireUnclaimedGuard?: boolean;
  sellerFee?: number;
  buyerFee?: number;
  naznetEarnings?: number;
}): Promise<{
  success: boolean;
  alreadyClaimed?: boolean;
  updatedRow?: any;
  errorMessage?: string;
}> {
  const {
    invoiceId,
    invoiceNumber,
    releaseAmount,
    nowIso,
    escrowCode,
    sellerFee,
    buyerFee,
    naznetEarnings,
  } = params;

  const useId = Boolean(invoiceId && isValidUuid(invoiceId));
  const useNum = Boolean(invoiceNumber && String(invoiceNumber).trim());
  if (!useId && !useNum) {
    return { success: false, errorMessage: 'Missing invoice identifier for database update.' };
  }

  const invUpdatePayload: Record<string, any> = {
    escrow_status: 'released',
    status: 'completed',
    escrow_claimed: true,
    escrow_claimed_at: nowIso,
    amount_paid: releaseAmount,
    balance_due: 0,
  };
  if (sellerFee !== undefined) {
    invUpdatePayload.sellerFee = sellerFee;
    invUpdatePayload.seller_fee = sellerFee;
  }
  if (buyerFee !== undefined) {
    invUpdatePayload.buyerFee = buyerFee;
    invUpdatePayload.buyer_fee = buyerFee;
  }
  if (naznetEarnings !== undefined) {
    invUpdatePayload.naznetEarnings = naznetEarnings;
    invUpdatePayload.naznet_earnings = naznetEarnings;
  }
  if (escrowCode) {
    invUpdatePayload.escrow_code = escrowCode;
  }

  // Resolve exact UUID id if caller only passed invoiceNumber
  let targetId = useId ? (invoiceId as string) : null;
  if (!targetId && useNum) {
    const { data: lookupRow } = await supabase
      .from('invoices')
      .select('id')
      .eq('invoice_number', String(invoiceNumber).trim())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lookupRow?.id) {
      targetId = String(lookupRow.id);
    }
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const query = targetId
      ? supabase.from('invoices').update(invUpdatePayload).eq('id', targetId).select('*').single()
      : supabase
          .from('invoices')
          .update(invUpdatePayload)
          .eq('invoice_number', String(invoiceNumber).trim())
          .select('*')
          .maybeSingle();

    const { data: updRow, error: updInvErr } = await query;

    if (!updInvErr && updRow) {
      invoicesTableMissing = false;
      return { success: true, updatedRow: updRow };
    }

    if (updInvErr) {
      const missingCol = updInvErr.message?.match(/Could not find the '([^']+)' column/i)?.[1];
      if (missingCol && Object.prototype.hasOwnProperty.call(invUpdatePayload, missingCol)) {
        delete invUpdatePayload[missingCol];
        continue;
      }

      console.error('INVOICE UPDATE FAILED:', updInvErr);
      return {
        success: false,
        errorMessage: `Invoice update failed: ${updInvErr.message}`,
      };
    }

    console.error('INVOICE UPDATE RETURNED NO ROW:', { targetId, invoiceNumber });
    return {
      success: false,
      errorMessage: 'Invoice update returned 0 rows (verify RLS policy or invoice id).',
    };
  }

  return { success: false, errorMessage: 'Unable to update invoice status in database.' };
}

/**
 * Keeps public.invoices, public.transactions, and wallet_transactions in sync
 * whenever an escrow claim is completed via the Orders tab (`claimEscrowOrderAtomic`)
 * or during stuck-claim repair (`repairUncreditedClaimedOrdersForShop`).
 */
export async function syncLinkedInvoiceToReleasedInSupabase(params: {
  invoiceNumber?: string | null;
  invoiceId?: string | null;
  releaseAmount?: number;
  escrowCode?: string | null;
  releasedAt?: string | null;
  shopName?: string | null;
}): Promise<ShopInvoice | null> {
  const cleanNum = String(params.invoiceNumber || '').trim();
  const cleanId = params.invoiceId && isValidUuid(params.invoiceId) ? params.invoiceId : null;
  if (!cleanNum && !cleanId) return null;

  const freshInv = await fetchInvoiceByIdOrNumberFromSupabase({
    invoiceId: cleanId,
    invoiceNumber: cleanNum || null,
  });

  if (!freshInv) return null;

  const invNum = freshInv.invoice_number || cleanNum;
  const nowIso = params.releasedAt || new Date().toISOString();
  const amount = safeAmount(params.releaseAmount ?? freshInv.grand_total, freshInv.grand_total);
  const resolvedCode = String(params.escrowCode || freshInv.escrow_code || '').trim() || null;

  const alreadyInvReleased =
    freshInv.escrow_claimed === true &&
    String(freshInv.escrow_status || '').toLowerCase() === 'released' &&
    String(freshInv.status || '').toLowerCase() === 'completed';

  if (!alreadyInvReleased) {
    await persistInvoiceReleasedStatusInSupabase({
      invoiceId: freshInv.id,
      invoiceNumber: invNum,
      releaseAmount: amount,
      nowIso,
      escrowCode: resolvedCode,
      requireUnclaimedGuard: false,
    });
  }

  // Update BOTH Buyer & Seller transactions rows in place to status='completed'
  if (invNum) {
    await supabase
      .from('transactions')
      .update({ status: 'completed' })
      .in('reference', [invNum, `${invNum}-SELLER`]);

    try {
      const escInv = escapePbFilterValue(invNum);
      const pendingWtxs: any[] = await runPbRequest((client) =>
        client.collection('wallet_transactions').getFullList({
          filter: `description ~ "${escInv}" && status = "pending"`,
        })
      );
      for (const row of pendingWtxs || []) {
        await runPbRequest((client) =>
          client.collection('wallet_transactions').update(row.id, { status: 'completed' })
        ).catch(() => {});
      }
    } catch {
      // non-blocking
    }
  }

  const latest =
    (await fetchInvoiceByIdOrNumberFromSupabase({
      invoiceId: freshInv.id,
      invoiceNumber: invNum,
    })) || {
      ...freshInv,
      escrow_code: resolvedCode || freshInv.escrow_code,
      status: 'completed',
      escrow_status: 'released',
      escrow_claimed: true,
      escrow_claimed_at: nowIso,
      amount_paid: amount,
      balance_due: 0,
    };

  // Automatically credit referrer ₦50 on buyer's FIRST completed purchase (idempotent)
  const invBuyerId = String(freshInv.buyer_id || '').trim();
  if (invBuyerId && isValidUuid(invBuyerId)) {
    qualifyReferralAfterSaleInSupabase(invBuyerId, {
      forceOrderCompleted: true,
      orderId: String(freshInv.id || invNum || ''),
    }).catch((refErr) => {
      console.warn('Non-blocking referral qualification note after invoice escrow:', refErr);
    });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('naznet_invoice_updated', { detail: latest }));
    window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
  }

  return latest;
}

export async function claimInvoiceEscrowWithCodeAtomic(params: {
  invoiceId: string;
  invoiceNumber?: string | null;
  codeInput: string;
  shopId: string;
  sellerId?: string | null;
  enteredBy?: string | null;
}): Promise<ClaimInvoiceEscrowResult> {
  const { invoiceId, invoiceNumber, codeInput, shopId, sellerId, enteredBy } = params;
  const cleanCode = String(codeInput || '').replace(/\D/g, '').trim();

  if (cleanCode.length !== 6) {
    return { success: false, message: 'Enter the 6-digit Escrow Code from customer.' };
  }

  // 1. Fetch authoritative Invoice from Supabase by id or invoice_number
  let freshInvoice: ShopInvoice | null = null;
  let dbInvRow: any = null;

  if (!invoicesTableMissing) {
    if (isValidUuid(invoiceId)) {
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .eq('id', invoiceId)
        .maybeSingle();
      if (error && isMissingInvoicesTable(error)) {
        invoicesTableMissing = true;
      } else if (data) {
        dbInvRow = data;
        freshInvoice = mapInvoiceRow(data);
      }
    }

    if (!dbInvRow && invoiceNumber && !invoicesTableMissing) {
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .eq('invoice_number', String(invoiceNumber).trim())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error && isMissingInvoicesTable(error)) {
        invoicesTableMissing = true;
      } else if (data) {
        dbInvRow = data;
        freshInvoice = mapInvoiceRow(data);
      }
    }
  }

  if (!freshInvoice) {
    freshInvoice =
      readLocalInvoicesFallback().find(
        (r) =>
          r.id === invoiceId ||
          (invoiceNumber && r.invoice_number === invoiceNumber)
      ) || null;
  }

  if (!freshInvoice) {
    return { success: false, message: 'Invoice record not found.' };
  }

  // Block claiming funds on a Self-Order / Self-Invoice
  if (isSelfInvoiceRow(freshInvoice, sellerId || enteredBy || null)) {
    return {
      success: false,
      message: 'Self Order - Cannot Claim. You cannot claim escrow funds on your own invoice.',
    };
  }

  const effectiveInvoiceId = String(dbInvRow?.id || freshInvoice.id || invoiceId);

  // 2. Double-Claim Guard (only blocks when DB already marks invoice completed/released)
  const invStatusLower = String(freshInvoice.status || '').toLowerCase();
  const invEscrowLower = String(freshInvoice.escrow_status || '').toLowerCase();
  if (
    freshInvoice.escrow_claimed === true ||
    invEscrowLower === 'released' ||
    invStatusLower === 'completed'
  ) {
    return {
      success: false,
      alreadyClaimed: true,
      updatedInvoice: freshInvoice,
      message: 'This order was already claimed',
    };
  }

  // 3. Find matching Order row if present (backup for escrow_code & split-claim sync check)
  let matchedOrder: any = null;
  const targetShopId =
    (shopId && isValidUuid(shopId) ? shopId : null) ||
    (freshInvoice.shop_id && isValidUuid(freshInvoice.shop_id) ? freshInvoice.shop_id : null);

  if (targetShopId) {
    const { data: shopOrders } = await supabase
      .from('orders')
      .select('*')
      .eq('shop_id', targetShopId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (Array.isArray(shopOrders)) {
      matchedOrder = shopOrders.find(
        (o: any) =>
          o.order_number === freshInvoice!.invoice_number ||
          o.invoice_number === freshInvoice!.invoice_number ||
          (Array.isArray(o.items) &&
            o.items.some((it: any) => it?.invoice_number === freshInvoice!.invoice_number))
      );
    }
  }

  const expectedCode = String(
    freshInvoice.escrow_code ||
      matchedOrder?.escrow_code ||
      matchedOrder?.escrow_secret_key ||
      matchedOrder?.secret_key ||
      ''
  ).trim();

  if (!expectedCode || cleanCode !== expectedCode) {
    return { success: false, message: 'Wrong escrow code, ask buyer for correct code' };
  }

  // SHOP RECEIVES ONLY ITEMS SUBTOTAL — NEVER NAZNET DELIVERY FEE AND NEVER BUYER FEE!
  // Seller Fee is deducted ONLY RIGHT NOW on Claim Funds based on Product Subtotal tier!
  const invDeliveryOption = normalizeDeliveryOption(
    freshInvoice.deliveryOption ?? freshInvoice.delivery_type,
    freshInvoice.delivery_fee
  );
  const deliveryFeeToNaznet =
    invDeliveryOption === 'naznet_delivery' ? safeAmount(freshInvoice.delivery_fee, 0) : 0;
  const invBuyerFee = resolveRecordBuyerFee(freshInvoice);
  const grossShopEarnings = Math.max(
    0,
    safeAmount(freshInvoice.grand_total, 0) - deliveryFeeToNaznet - invBuyerFee
  );
  if (grossShopEarnings <= 0) {
    return { success: false, message: 'Invoice items subtotal is ₦0 - cannot release.' };
  }
  const { settings: liveChargeSettings } = await fetchTransactionChargeSettings().catch(() => ({
    settings: getCachedTransactionChargeSettings(),
  }));
  const sellerChargeCalc = calculateSellerFee(grossShopEarnings, liveChargeSettings);
  const sellerFee = sellerChargeCalc.sellerFee;
  const releaseAmount = sellerChargeCalc.netSellerReceives;
  const naznetEarnings = sellerFee + invBuyerFee;

  const nowIso = new Date().toISOString();

  // 4. Fetch authoritative Shop row BEFORE updating invoice
  const { data: freshShop, error: shopFetchErr } = await supabase
    .from('shops')
    .select('*')
    .eq('id', targetShopId)
    .maybeSingle();

  if (shopFetchErr || !freshShop) {
    return {
      success: false,
      message: shopFetchErr?.message || 'Unable to load Shop Wallet from database.',
    };
  }

  const verifiedShopId = String(freshShop.id || targetShopId || '');
  const shopPhotos = resolveShopPhotoFields(freshShop);
  const resolvedShopName = String(freshInvoice.shop_name || freshShop.name || 'Naznet Market Shop');
  const resolvedShopPhone = String(freshInvoice.shop_phone || freshShop.phone || '');
  const resolvedShopLogo = freshInvoice.shop_logo_url || shopPhotos.logoUrl || null;
  const resolvedShopLoc =
    freshInvoice.shop_location ||
    [freshShop.stall_number, freshShop.market_name || freshShop.market, freshShop.state]
      .filter(Boolean)
      .join(', ');

  // Check if linked Order was ALREADY claimed earlier (via Orders tab prior to sync fix) -> heal invoice & transactions ONLY (NO double wallet credit!)
  const orderAlreadyClaimed =
    matchedOrder &&
    (matchedOrder.is_claimed === true ||
      matchedOrder.escrow_claimed === true ||
      String(matchedOrder.status || '').trim().toLowerCase() === 'claimed' ||
      String(matchedOrder.status || '').trim().toLowerCase() === 'delivered' ||
      String(matchedOrder.status || '').trim().toLowerCase() === 'completed');

  if (orderAlreadyClaimed) {
    const claimTime = matchedOrder.escrow_claimed_at || nowIso;
    const invSyncRes = await persistInvoiceReleasedStatusInSupabase({
      invoiceId: effectiveInvoiceId,
      invoiceNumber: freshInvoice.invoice_number,
      releaseAmount,
      nowIso: claimTime,
      escrowCode: cleanCode,
      requireUnclaimedGuard: true,
    });

    if (!invSyncRes.success && !invSyncRes.alreadyClaimed) {
      return {
        success: false,
        message: invSyncRes.errorMessage || 'Failed to update invoice status in database.',
      };
    }

    await supabase
      .from('transactions')
      .update({ status: 'completed' })
      .in('reference', [freshInvoice.invoice_number, `${freshInvoice.invoice_number}-SELLER`]);

    try {
      const escInv = escapePbFilterValue(freshInvoice.invoice_number);
      const pendingWtxs: any[] = await runPbRequest((client) =>
        client.collection('wallet_transactions').getFullList({
          filter: `description ~ "${escInv}" && status = "pending"`,
        })
      );
      for (const row of pendingWtxs || []) {
        await runPbRequest((client) =>
          client.collection('wallet_transactions').update(row.id, { status: 'completed' })
        ).catch(() => {});
      }
    } catch {
      // non-blocking
    }

    // Auto-deduct stock & release reservation idempotently for all items on this completed invoice
    try {
      await deductStockForCompletedSale({
        shopId: verifiedShopId,
        reference: freshInvoice.invoice_number,
        altReferences: [
          effectiveInvoiceId,
          freshInvoice.id,
          matchedOrder?.id ? String(matchedOrder.id) : null,
          matchedOrder?.order_number ? String(matchedOrder.order_number) : null,
        ],
        referenceType: 'invoice',
        items: Array.isArray(freshInvoice.items) ? freshInvoice.items : [],
        completedAt: claimTime,
      });
    } catch (stockErr) {
      console.warn('Non-blocking stock deduction note (heal path):', stockErr);
    }

    const dbUpdatedInv =
      (await fetchInvoiceByIdOrNumberFromSupabase({
        invoiceId: effectiveInvoiceId,
        invoiceNumber: freshInvoice.invoice_number,
      })) || {
        ...freshInvoice,
        shop_name: resolvedShopName,
        shop_phone: resolvedShopPhone,
        shop_logo_url: resolvedShopLogo,
        shop_location: resolvedShopLoc,
        escrow_code: cleanCode,
        status: 'completed',
        escrow_status: 'released',
        escrow_claimed: true,
        escrow_claimed_at: claimTime,
        amount_paid: releaseAmount,
        balance_due: 0,
      };

    const availBalNow = readShopAvailableFromRow(freshShop);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
      window.dispatchEvent(new CustomEvent('naznet_invoice_updated', { detail: dbUpdatedInv }));
    }

    return {
      success: true,
      amountCredited: 0,
      newAvailableBalance: availBalNow,
      updatedInvoice: dbUpdatedInv,
      message: 'Trade Completed ✓ - Receipt Updated to Completed',
    };
  }

  const prevAvailBal = readShopAvailableFromRow(freshShop);
  const prevShopBal = safeAmount(freshShop.shop_balance ?? prevAvailBal, prevAvailBal);
  const prevLegacyBal = safeAmount(freshShop.balance ?? prevAvailBal, prevAvailBal);
  const prevDelivered = safeAmount(freshShop.delivered_earnings, 0);
  const prevPending = safeAmount(freshShop.pending_escrow ?? freshShop.pending_balance, 0);

  const nextAvailBal = prevAvailBal + releaseAmount;
  const nextShopBal = prevShopBal + releaseAmount;
  const nextLegacyBal = prevLegacyBal + releaseAmount;
  const nextDelivered = prevDelivered + releaseAmount;
  const nextPending = Math.max(0, prevPending - grossShopEarnings);

  const shopSnapshotBefore = {
    shop_balance: freshShop.shop_balance ?? prevShopBal,
    available_balance: freshShop.available_balance ?? prevAvailBal,
    shop_available_balance: freshShop.shop_available_balance ?? prevAvailBal,
    balance: freshShop.balance ?? prevLegacyBal,
    delivered_earnings: freshShop.delivered_earnings ?? prevDelivered,
    pending_escrow: freshShop.pending_escrow ?? prevPending,
    pending_balance: freshShop.pending_balance ?? prevPending,
  };

  // 5. Update SAME public.invoices row to Released / Completed + save Seller/Buyer/Naznet charges
  if (!invoicesTableMissing && (dbInvRow || isValidUuid(effectiveInvoiceId) || freshInvoice.invoice_number)) {
    const updRes = await persistInvoiceReleasedStatusInSupabase({
      invoiceId: effectiveInvoiceId,
      invoiceNumber: freshInvoice.invoice_number,
      releaseAmount: safeAmount(freshInvoice.grand_total, releaseAmount),
      nowIso,
      escrowCode: cleanCode,
      requireUnclaimedGuard: true,
      sellerFee,
      buyerFee: invBuyerFee,
      naznetEarnings,
    });

    if (!updRes.success) {
      return {
        success: false,
        alreadyClaimed: updRes.alreadyClaimed,
        message: updRes.errorMessage || 'Unable to update invoice status in database.',
      };
    }
  }

  // 6. Credit Seller Shop Wallet in PocketBase (`shop_wallets` + `shops`)
  const existingPbWallet = await pbGetShopWallet(verifiedShopId);
  const walletNextBal = (existingPbWallet ? existingPbWallet.balance : prevAvailBal) + releaseAmount;
  await pbUpsertShopWalletBalance({
    shopId: verifiedShopId,
    userId: sellerId || freshShop.owner_id,
    balance: walletNextBal,
    status: 'active',
  });

  const shopCreditRes = await updateShopRowSchemaAdaptive(verifiedShopId, {
    pending_escrow: nextPending,
    pending_balance: nextPending,
    shop_balance: nextShopBal,
    available_balance: walletNextBal,
    shop_available_balance: walletNextBal,
    balance: nextLegacyBal,
    delivered_earnings: nextDelivered,
  });

  if (shopCreditRes.error) {
    if (!invoicesTableMissing && isValidUuid(effectiveInvoiceId)) {
      await supabase
        .from('invoices')
        .update({
          status: dbInvRow?.status || 'pending_escrow',
          escrow_status: 'pending',
          escrow_claimed: false,
          escrow_claimed_at: null,
        })
        .eq('id', effectiveInvoiceId);
    }
    return {
      success: false,
      message: `Failed to credit Shop Wallet: ${shopCreditRes.error.message}`,
    };
  }

  // 7. Update linked Order row to claimed + save sellerFee, buyerFee, naznetEarnings
  if (matchedOrder?.id) {
    const updatedOrderItems =
      Array.isArray(matchedOrder.items) && matchedOrder.items.length > 0
        ? matchedOrder.items.map((it: any, idx: number) =>
            idx === 0
              ? {
                  ...it,
                  buyerFee: invBuyerFee,
                  buyer_fee: invBuyerFee,
                  sellerFee,
                  seller_fee: sellerFee,
                  naznetEarnings,
                  naznet_earnings: naznetEarnings,
                  escrow_released_amount: releaseAmount,
                }
              : it
          )
        : undefined;
    const orderUpdPayload: Record<string, any> = {
      status: 'claimed',
      escrow_claimed: true,
      escrow_claimed_at: nowIso,
      escrow_released_amount: releaseAmount,
      sellerFee,
      seller_fee: sellerFee,
      buyerFee: invBuyerFee,
      buyer_fee: invBuyerFee,
      naznetEarnings,
      naznet_earnings: naznetEarnings,
      ...(updatedOrderItems ? { items: updatedOrderItems } : {}),
      escrow_code_entered_by: enteredBy || sellerId || freshShop.owner_id || 'seller',
      escrow_code_entered_at: nowIso,
    };
    for (let attempt = 0; attempt < 16; attempt++) {
      const { error: oErr } = await supabase
        .from('orders')
        .update(orderUpdPayload)
        .eq('id', matchedOrder.id);
      if (!oErr) break;
      const missingCol = oErr.message?.match(/Could not find the '([^']+)' column/i)?.[1];
      if (missingCol && Object.prototype.hasOwnProperty.call(orderUpdPayload, missingCol)) {
        delete orderUpdPayload[missingCol];
        continue;
      }
      break;
    }
  }

  // 8. Create PocketBase `wallet_transactions` credit record
  const auditOrderRef = matchedOrder?.id ? String(matchedOrder.id) : freshInvoice.invoice_number;
  const wTxRes = await insertWalletTransactionAtomic({
    shopId: verifiedShopId,
    userId: sellerId || freshShop.owner_id,
    orderId: auditOrderRef,
    type: 'credit',
    amount: releaseAmount,
    balanceBefore: existingPbWallet ? existingPbWallet.balance : prevAvailBal,
    balanceAfter: walletNextBal,
    status: 'completed',
    description:
      sellerFee > 0
        ? `Invoice ${freshInvoice.invoice_number} Released - Code ${cleanCode} (₦${grossShopEarnings.toLocaleString('en-NG')} - ₦${sellerFee.toLocaleString('en-NG')} Naznet Seller Charge)`
        : `Invoice ${freshInvoice.invoice_number} Released - Code ${cleanCode}`,
  });

  if (wTxRes.error) {
    await pbUpsertShopWalletBalance({
      shopId: verifiedShopId,
      userId: sellerId || freshShop.owner_id,
      balance: existingPbWallet ? existingPbWallet.balance : prevAvailBal,
      status: 'active',
    }).catch(() => {});
    await updateShopRowSchemaAdaptive(verifiedShopId, shopSnapshotBefore);
    if (!invoicesTableMissing && isValidUuid(effectiveInvoiceId)) {
      await supabase
        .from('invoices')
        .update({
          status: dbInvRow?.status || 'pending_escrow',
          escrow_status: 'pending',
          escrow_claimed: false,
          escrow_claimed_at: null,
        })
        .eq('id', effectiveInvoiceId);
    }
    return {
      success: false,
      message: `Wallet ledger error (rolled back): ${wTxRes.error.message}`,
    };
  }

  // 9. Update EXISTING transactions rows in place (Seller & Buyer) to status='completed' — NO duplicate rows
  const { error: txUpdErr } = await supabase
    .from('transactions')
    .update({ status: 'completed' })
    .in('reference', [freshInvoice.invoice_number, `${freshInvoice.invoice_number}-SELLER`]);

  if (txUpdErr) {
    console.warn('Non-blocking transactions status update note:', txUpdErr.message);
  }

  try {
    const escInv = escapePbFilterValue(freshInvoice.invoice_number);
    const pendingWtxs: any[] = await runPbRequest((client) =>
      client.collection('wallet_transactions').getFullList({
        filter: `description ~ "${escInv}" && status = "pending"`,
      })
    );
    for (const row of pendingWtxs || []) {
      await runPbRequest((client) =>
        client.collection('wallet_transactions').update(row.id, { status: 'completed' })
      ).catch(() => {});
    }
  } catch {
    // non-blocking
  }

  // 9b. AUTO-DEDUCT STOCK & RELEASE RESERVATION ON COMPLETION (Atomic & Idempotent)
  try {
    await deductStockForCompletedSale({
      shopId: verifiedShopId,
      reference: freshInvoice.invoice_number,
      altReferences: [
        effectiveInvoiceId,
        freshInvoice.id,
        matchedOrder?.id ? String(matchedOrder.id) : null,
        matchedOrder?.order_number ? String(matchedOrder.order_number) : null,
      ],
      referenceType: 'invoice',
      items: Array.isArray(freshInvoice.items) ? freshInvoice.items : [],
      completedAt: nowIso,
    });
  } catch (stockErr) {
    console.warn('Non-blocking stock deduction note:', stockErr);
  }

  // 10. Notify Buyer that SAME invoice receipt transformed to COMPLETED ✓
  const buyerNotifTitle = 'Trade Completed ✓';
  const buyerNotifMessage = `Your ₦${releaseAmount.toLocaleString('en-NG')} for Invoice ${freshInvoice.invoice_number} has been released to ${resolvedShopName}. Goods received — tap to view Completed Receipt.`;
  saveTradeCompletionNotification({
    id: `trade-complete-${freshInvoice.invoice_number}`,
    userId: freshInvoice.buyer_id || null,
    title: buyerNotifTitle,
    message: buyerNotifMessage,
    time: new Date(nowIso).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' }),
    read: false,
    invoiceNumber: freshInvoice.invoice_number,
    invoiceId: effectiveInvoiceId,
  });

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(buyerNotifTitle, { body: buyerNotifMessage });
    } catch {
      // ignore sandboxed notification errors
    }
  }

  // 11. Re-fetch authoritative invoice & shop row from Supabase so local state always reflects DB truth
  const dbRefreshedInvoice = await fetchInvoiceByIdOrNumberFromSupabase({
    invoiceId: effectiveInvoiceId,
    invoiceNumber: freshInvoice.invoice_number,
  });

  const updatedInvoiceObj: ShopInvoice = {
    ...freshInvoice,
    ...(dbRefreshedInvoice || {}),
    id: effectiveInvoiceId,
    shop_name: dbRefreshedInvoice?.shop_name || resolvedShopName,
    shop_phone: dbRefreshedInvoice?.shop_phone || resolvedShopPhone,
    shop_logo_url: dbRefreshedInvoice?.shop_logo_url || resolvedShopLogo,
    shop_location: dbRefreshedInvoice?.shop_location || resolvedShopLoc,
    escrow_code: dbRefreshedInvoice?.escrow_code || cleanCode,
    status: dbRefreshedInvoice?.status || 'completed',
    escrow_status: dbRefreshedInvoice?.escrow_status || 'released',
    escrow_claimed: dbRefreshedInvoice?.escrow_claimed ?? true,
    escrow_claimed_at: dbRefreshedInvoice?.escrow_claimed_at || nowIso,
    amount_paid: dbRefreshedInvoice?.amount_paid ?? releaseAmount,
    balance_due: dbRefreshedInvoice?.balance_due ?? 0,
  };

  const localExisting = readLocalInvoicesFallback();
  if (localExisting.some((r) => r.id === effectiveInvoiceId)) {
    writeLocalInvoiceFallback(updatedInvoiceObj);
  }

  const { data: verifiedShop } = await supabase
    .from('shops')
    .select('*')
    .eq('id', verifiedShopId)
    .maybeSingle();
  const verifiedAvail = verifiedShop ? readShopAvailableFromRow(verifiedShop) : nextAvailBal;

  // Automatically settle Staff Referral Commission from Naznet Seller Fee (idempotent by invoice/order id)
  if (sellerFee > 0) {
    try {
      await settleStaffCommissionForOrder({
        orderId: String(effectiveInvoiceId || freshInvoice.invoice_number),
        orderRef: String(freshInvoice.invoice_number || effectiveInvoiceId),
        shopId: verifiedShopId,
        shopName: String(verifiedShop?.name || resolvedShopName || 'Vendor Shop'),
        orderAmount: grossShopEarnings,
        sellerFee,
        referredByStaffId: String(
          verifiedShop?.referredByStaffId ||
            verifiedShop?.referredBy ||
            verifiedShop?.referred_by ||
            ''
        ).trim(),
        referredByStaffCode: String(
          verifiedShop?.referredByStaffCode || verifiedShop?.referredByCode || ''
        ).trim(),
      });
    } catch (staffCommErr) {
      console.warn('Non-blocking invoice staff commission note:', staffCommErr);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
    window.dispatchEvent(new CustomEvent('naznet_invoice_updated', { detail: updatedInvoiceObj }));
  }

  return {
    success: true,
    grossShopEarnings,
    sellerFee,
    buyerFee: invBuyerFee,
    naznetEarnings,
    amountCredited: releaseAmount,
    deliveryFeeToNaznet,
    newAvailableBalance: verifiedAvail,
    updatedInvoice: {
      ...updatedInvoiceObj,
      sellerFee,
      seller_fee: sellerFee,
      buyerFee: invBuyerFee,
      buyer_fee: invBuyerFee,
      naznetEarnings,
      naznet_earnings: naznetEarnings,
    },
    message:
      sellerFee > 0
        ? `Trade Completed ✓ - ₦${releaseAmount.toLocaleString('en-NG')} credited to Shop Wallet (₦${grossShopEarnings.toLocaleString('en-NG')} - ₦${sellerFee.toLocaleString('en-NG')} Naznet Seller Charge)`
        : deliveryFeeToNaznet > 0
        ? formatClaimSplitConfirmation(releaseAmount, deliveryFeeToNaznet)
        : `Trade Completed ✓ - ₦${releaseAmount.toLocaleString('en-NG')} (Items only) added to Shop Wallet`,
  };
}

async function loadCanvasSafeLogoImage(url: string): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || !isValidShopImageUrl(url)) return null;

  const tryDirectLoad = (imgSrc: string, useCorsAttr: boolean) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (useCorsAttr && !imgSrc.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      const timer = window.setTimeout(() => resolve(null), 4500);
      img.onload = () => {
        window.clearTimeout(timer);
        resolve(img.naturalWidth > 0 ? img : null);
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = imgSrc;
    });

  // 1. Direct CORS-enabled load (or Data URL)
  const direct = await tryDirectLoad(url, true);
  if (direct) return direct;

  // 2. Fallback: fetch with CORS & convert to Data URL so canvas stays untainted
  if (!url.startsWith('data:')) {
    try {
      const resp = await fetch(url, { mode: 'cors', cache: 'no-cache' });
      if (resp.ok) {
        const blob = await resp.blob();
        const dataUrl = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () =>
            resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (dataUrl) {
          return await tryDirectLoad(dataUrl, false);
        }
      }
    } catch {
      // fallback cleanly to initials
    }
  }

  return null;
}

export async function downloadInvoiceReceiptImage(invoice: ShopInvoice): Promise<void> {
  if (typeof document === 'undefined') return;

  // Resolve live shop details (especially logo_url) from public.shops if missing or stale
  let resolvedShopName = invoice.shop_name || 'Naznet Verified Shop';
  let resolvedShopPhone = invoice.shop_phone || '';
  let resolvedShopLoc = invoice.shop_location || '';
  let resolvedLogoUrl = isValidShopImageUrl(invoice.shop_logo_url)
    ? String(invoice.shop_logo_url).trim()
    : null;

  const liveShop = await fetchLiveShopDetailsForInvoice({
    shopId: invoice.shop_id,
    sellerId: invoice.seller_id,
    shopName: invoice.shop_name,
  });
  if (liveShop) {
    if (liveShop.logoUrl) resolvedLogoUrl = liveShop.logoUrl;
    if (liveShop.name && !invoice.shop_name) resolvedShopName = liveShop.name;
    if (liveShop.phone && !resolvedShopPhone) resolvedShopPhone = liveShop.phone;
    if (liveShop.location && !resolvedShopLoc) resolvedShopLoc = liveShop.location;
  }

  const loadedLogoImg = resolvedLogoUrl ? await loadCanvasSafeLogoImage(resolvedLogoUrl) : null;

  const isCancelled = isCancelledOrderStatus(invoice.status, invoice.escrow_status);
  const isCompleted =
    !isCancelled &&
    (invoice.escrow_claimed === true ||
      invoice.escrow_status === 'released' ||
      invoice.status === 'completed' ||
      invoice.status === 'paid');
  const isPendingEscrow =
    !isCancelled &&
    !isCompleted &&
    invoice.status !== 'draft' &&
    (invoice.status === 'pending_escrow' ||
      (invoice.escrow_status === 'pending' && Boolean(invoice.escrow_code)));

  const fmtDate = (iso?: string | null) => {
    if (!iso) return '-';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? String(iso)
      : d.toLocaleString('en-NG', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
  };

  const items = Array.isArray(invoice.items) ? invoice.items : [];
  const scale = 2;
  const width = 440;
  const hasDeliverySplit =
    normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) ===
      'naznet_delivery' && safeAmount(invoice.delivery_fee, 0) > 0;
  const baseHeight =
    (isCompleted || isCancelled ? 535 : 485) +
    (hasDeliverySplit ? 44 : 0) +
    Math.max(1, items.length) * 30;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = baseHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);

  // White background card
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, baseHeight);

  // Purple Gradient Header
  const grad = ctx.createLinearGradient(0, 0, width, 86);
  grad.addColorStop(0, '#7C3AED');
  grad.addColorStop(1, '#9333EA');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, 86);

  const shopName = resolvedShopName;
  const initials = shopName
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  // Circular Gold-Bordered Avatar (Real Shop Logo if loaded, else Initials fallback)
  const avatarX = 42;
  const avatarY = 43;
  const avatarR = 21;

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
  ctx.fill();

  let drewLogoImage = false;
  if (loadedLogoImg) {
    try {
      ctx.save();
      ctx.beginPath();
      ctx.arc(avatarX, avatarY, avatarR - 1.5, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();

      // Cover-fit square crop so logo never stretches
      const iw = loadedLogoImg.naturalWidth || loadedLogoImg.width || 100;
      const ih = loadedLogoImg.naturalHeight || loadedLogoImg.height || 100;
      const box = (avatarR - 1) * 2;
      const coverScale = Math.max(box / iw, box / ih);
      const drawW = iw * coverScale;
      const drawH = ih * coverScale;
      ctx.drawImage(loadedLogoImg, avatarX - drawW / 2, avatarY - drawH / 2, drawW, drawH);
      ctx.restore();
      drewLogoImage = true;
    } catch {
      ctx.restore();
      drewLogoImage = false;
    }
  }

  if (!drewLogoImage) {
    ctx.fillStyle = '#7C3AED';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials, avatarX, 48);
  }

  // Gold Border Ring on Top
  ctx.strokeStyle = '#FFD700';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
  ctx.stroke();

  // Shop Title + Phone
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.fillText(shopName.toUpperCase().slice(0, 26), 74, 38);
  ctx.fillStyle = '#EDE9FE';
  ctx.font = '600 10.5px system-ui, sans-serif';
  ctx.fillText(
    resolvedShopPhone || resolvedShopLoc || 'Naznet Verified Merchant',
    74,
    56
  );

  // Top Row: Invoice INV-... Left, Dynamic Status Badge Right
  let y = 114;
  ctx.fillStyle = '#7C3AED';
  ctx.font = 'bold 13px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(
    isCancelled
      ? `Invoice ${invoice.invoice_number} - Cancelled`
      : `Invoice ${invoice.invoice_number}`,
    20,
    y
  );

  // Status Pill Badge (Red when Cancelled, Green when Completed, Orange when Pending)
  const badgeText = isCancelled
    ? 'CANCELLED - REFUNDED'
    : isCompleted
    ? 'COMPLETED ✓'
    : isPendingEscrow
    ? 'PENDING ESCROW'
    : invoice.status === 'draft'
    ? 'DRAFT'
    : 'UNPAID';
  const badgeW = isCancelled ? 152 : isCompleted ? 104 : 122;
  ctx.fillStyle = isCancelled
    ? '#FEE2E2'
    : isCompleted
    ? '#E8F5E9'
    : isPendingEscrow
    ? '#FFF3E0'
    : '#F3E8FF';
  ctx.fillRect(width - 20 - badgeW, y - 16, badgeW, 22);
  ctx.fillStyle = isCancelled
    ? '#DC2626'
    : isCompleted
    ? '#2E7D32'
    : isPendingEscrow
    ? '#E65100'
    : '#7C3AED';
  ctx.font = '900 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, width - 20 - badgeW / 2, y - 1);

  y += 16;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillText(`Date: ${fmtDate(invoice.created_at)}`, 20, y);

  // Billed To Box
  y += 14;
  ctx.fillStyle = '#F9F5FF';
  ctx.fillRect(16, y, width - 32, 46);
  ctx.fillStyle = '#7C3AED';
  ctx.font = '900 9.5px system-ui, sans-serif';
  ctx.fillText('BILLED TO', 24, y + 15);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillText(
    `${invoice.buyer_name}${invoice.buyer_phone ? ` (${invoice.buyer_phone})` : ''}`,
    24,
    y + 30
  );
  const canvasDeliveryOpt = normalizeDeliveryOption(
    invoice.deliveryOption ?? invoice.delivery_type,
    invoice.delivery_fee
  );
  ctx.fillStyle = '#475569';
  ctx.font = '600 9.5px system-ui, sans-serif';
  ctx.fillText(
    canvasDeliveryOpt === 'pickup'
      ? 'Delivery: Pickup Yourself (FREE)'
      : canvasDeliveryOpt === 'shop_rider'
      ? "Delivery: Contact Shop's Riders (Pay Rider Directly)"
      : `Delivery: ₦${Number(invoice.delivery_fee).toLocaleString('en-NG')}`,
    24,
    y + 42
  );

  // Items Table Header
  y += 58;
  ctx.fillStyle = '#F9F5FF';
  ctx.fillRect(16, y, width - 32, 24);
  ctx.fillStyle = '#7C3AED';
  ctx.font = '900 9.5px system-ui, sans-serif';
  ctx.fillText('NAME', 22, y + 15);
  ctx.textAlign = 'center';
  ctx.fillText('QTY', 228, y + 15);
  ctx.textAlign = 'right';
  ctx.fillText('RATE', 320, y + 15);
  ctx.fillText('TOTAL', width - 22, y + 15);
  ctx.textAlign = 'left';

  y += 38;
  items.forEach((it) => {
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 10.5px system-ui, sans-serif';
    ctx.fillText(String(it.name || 'Item').slice(0, 24), 22, y);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = '600 10.5px monospace';
    ctx.fillText(`${it.qty}`, 228, y);
    ctx.textAlign = 'right';
    ctx.fillText(`₦${Number(it.rate).toLocaleString('en-NG')}`, 320, y);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 10.5px system-ui, sans-serif';
    ctx.fillText(`₦${Number(it.total).toLocaleString('en-NG')}`, width - 22, y);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#F1F5F9';
    ctx.beginPath();
    ctx.moveTo(16, y + 9);
    ctx.lineTo(width - 16, y + 9);
    ctx.stroke();
    y += 28;
  });

  // Summary Box
  y += 8;
  const drawKV = (label: string, val: string, valColor = '#0F172A', bold = false) => {
    ctx.fillStyle = '#475569';
    ctx.font = '600 10.5px system-ui, sans-serif';
    ctx.fillText(label, 20, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = valColor;
    ctx.font = `${bold ? '800' : '600'} 10.5px system-ui, sans-serif`;
    ctx.fillText(val, width - 20, y);
    ctx.textAlign = 'left';
    y += 19;
  };

  const canvasNaznetFee =
    canvasDeliveryOpt === 'naznet_delivery' ? safeAmount(invoice.delivery_fee, 0) : 0;
  const canvasBuyerFee = resolveRecordBuyerFee(invoice);
  const canvasScopeLabel = formatDeliveryScopeLabel(
    invoice.delivery_scope ?? invoice.delivery_breakdown?.[0]?.scope
  );
  const canvasShopEarnings = Math.max(
    0,
    safeAmount(invoice.grand_total, 0) - canvasNaznetFee - canvasBuyerFee
  );

  drawKV('Subtotal (Items):', `₦${Number(invoice.subtotal).toLocaleString('en-NG')}`, '#0F172A', true);
  drawKV(
    canvasNaznetFee > 0 ? `Delivery (${canvasScopeLabel}):` : 'Delivery:',
    canvasNaznetFee > 0
      ? `₦${canvasNaznetFee.toLocaleString('en-NG')}`
      : canvasDeliveryOpt === 'shop_rider'
      ? '₦0 (Shop Rider)'
      : 'FREE (Pickup)',
    '#059669',
    true
  );
  if (canvasBuyerFee > 0) {
    drawKV('Buyer Fee:', `₦${canvasBuyerFee.toLocaleString('en-NG')}`, '#7C3AED', true);
  }

  ctx.strokeStyle = '#E9D5FF';
  ctx.beginPath();
  ctx.moveTo(16, y - 6);
  ctx.lineTo(width - 16, y - 6);
  ctx.stroke();
  y += 8;

  ctx.fillStyle = '#0F172A';
  ctx.font = '900 13px system-ui, sans-serif';
  ctx.fillText('TOTAL PAID:', 20, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7C3AED';
  ctx.font = '900 14.5px system-ui, sans-serif';
  ctx.fillText(`₦${Number(invoice.grand_total).toLocaleString('en-NG')}`, width - 20, y);
  ctx.textAlign = 'left';
  y += 22;

  if (canvasNaznetFee > 0) {
    drawKV('Shop will receive:', `₦${canvasShopEarnings.toLocaleString('en-NG')}`, '#047857', true);
    drawKV('Naznet Delivery Earnings:', `₦${canvasNaznetFee.toLocaleString('en-NG')}`, '#6D28D9', true);
  }

  // BALANCE DUE / ESCROW STATUS ROW (Discount & Deposit are hidden from buyer receipts/PDF)
  ctx.fillStyle = '#0F172A';
  ctx.font = '900 11px system-ui, sans-serif';
  ctx.fillText('BALANCE DUE:', 20, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = isCancelled ? '#DC2626' : isCompleted ? '#2E7D32' : isPendingEscrow ? '#E65100' : '#E11D48';
  ctx.font = '900 11.5px system-ui, sans-serif';
  ctx.fillText(
    isCancelled
      ? '₦0 - REFUNDED TO BUYER'
      : isCompleted
      ? '₦0 (RELEASED ✓)'
      : isPendingEscrow
      ? '₦0 (HELD IN ESCROW 🛡️)'
      : `₦${Number(invoice.balance_due).toLocaleString('en-NG')}`,
    width - 20,
    y
  );
  ctx.textAlign = 'left';
  y += 20;

  if (isCancelled) {
    drawKV(
      'Amount Refunded:',
      `₦${Number(invoice.grand_total).toLocaleString('en-NG')} to Buyer Wallet`,
      '#059669',
      true
    );
  }

  // COMPLETED ON + ESCROW CODE VERIFIED ROWS (ONLY in Completed State)
  if (isCompleted) {
    drawKV(
      'Completed On:',
      fmtDate(invoice.escrow_claimed_at || invoice.created_at),
      '#475569',
      true
    );
    drawKV(
      'Escrow Code:',
      `${invoice.escrow_code || 'Verified'} ✓ Verified`,
      '#2E7D32',
      true
    );
  }

  // Footer
  y += 14;
  ctx.textAlign = 'center';
  ctx.fillStyle = isCancelled ? '#DC2626' : isCompleted ? '#2E7D32' : '#059669';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.fillText(
    isCancelled
      ? 'Cancelled - Money Returned to Buyer'
      : isCompleted
      ? 'Completed ✓ - Goods Delivered + Payment Released - Protected by Naznet Escrow'
      : '🛡️ Protected by Naznet Escrow',
    width / 2,
    y
  );

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/png');
  } catch {
    // Safety fallback: if tainted for any reason, redraw initials cleanly so download never fails
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7C3AED';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials, avatarX, 48);
    ctx.strokeStyle = '#FFD700';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
    ctx.stroke();
    dataUrl = canvas.toDataURL('image/png');
  }

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${invoice.invoice_number}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadPrintableInvoiceHtml(invoice: ShopInvoice): void {
  if (typeof document === 'undefined') return;
  const rowsHtml = invoice.items
    .map(
      (it) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${it.name}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;">${it.qty}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">₦${Number(it.rate).toLocaleString('en-NG')}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">₦${Number(it.total).toLocaleString('en-NG')}</td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${invoice.invoice_number} - ${invoice.shop_name || 'Naznet Market Invoice'}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 24px; max-width: 680px; margin: auto; }
  .card { border: 1px solid #cbd5e1; border-radius: 16px; padding: 24px; }
  .header { display:flex; align-items:center; justify-content:space-between; border-bottom:2px solid #f1f5f9; padding-bottom:16px; margin-bottom:16px; }
  .logo { width:64px; height:64px; border-radius:50%; object-fit:cover; border:3px solid #FFD700; }
  table { width:100%; border-collapse:collapse; margin:16px 0; font-size:13px; }
  th { background:#f9f5ff; text-align:left; padding:8px; font-size:11px; text-transform:uppercase; color:#7c3aed; }
  .summary { background:#f9f5ff; border:1px solid #e9d5ff; border-radius:12px; padding:14px; font-size:13px; }
  .footer { margin-top:20px; text-align:center; font-size:12px; color:#059669; font-weight:700; }
</style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div style="display:flex;align-items:center;gap:12px;">
        ${invoice.shop_logo_url ? `<img class="logo" src="${getThumbnailUrl(invoice.shop_logo_url)}" alt="Logo" />` : ''}
        <div>
          <h1 style="margin:0;font-size:18px;">${invoice.shop_name || 'Naznet Market Shop'}</h1>
          ${invoice.shop_location ? `<p style="margin:2px 0 0;font-size:12px;color:#64748b;">${invoice.shop_location}</p>` : ''}
        </div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:13px;font-weight:800;color:#7c3aed;">${invoice.invoice_number}</div>
        ${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? `<div style="display:inline-block;margin-top:4px;padding:3px 8px;border-radius:999px;background:#fee2e2;color:#dc2626;font-size:10px;font-weight:900;">CANCELLED - REFUNDED</div>` : ''}
        <div style="font-size:11px;color:#64748b;">${new Date(invoice.created_at).toLocaleDateString('en-NG')}</div>
      </div>
    </div>
    ${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? `<div style="padding:10px 12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;font-size:12px;font-weight:700;margin-bottom:12px;">This escrow code is no longer valid - Order was cancelled.</div>` : ''}
    <div style="font-size:13px;margin-bottom:12px;">
      <strong>Billed To:</strong> ${invoice.buyer_name} (${invoice.buyer_phone})
      ${invoice.buyer_address ? `<div>Address: ${invoice.buyer_address}</div>` : ''}
    </div>
    <table>
      <thead>
        <tr>
          <th>Item</th><th style="text-align:center;">Qty</th><th style="text-align:right;">Rate</th><th style="text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="summary">
      <div style="display:flex;justify-content:space-between;"><span>Subtotal (Items)</span><span>₦${Number(invoice.subtotal).toLocaleString('en-NG')}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>${normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'naznet_delivery' && invoice.delivery_fee > 0 ? `Delivery (${formatDeliveryScopeLabel(invoice.delivery_scope ?? invoice.delivery_breakdown?.[0]?.scope)})` : `Delivery (${DELIVERY_OPTION_SHORT_LABELS[normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee)]})`}</span><span>${normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'naznet_delivery' && invoice.delivery_fee > 0 ? `₦${Number(invoice.delivery_fee).toLocaleString('en-NG')}` : normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'shop_rider' ? '₦0 (Pay Rider Directly)' : 'FREE'}</span></div>
      ${resolveRecordBuyerFee(invoice) > 0 ? `<div style="display:flex;justify-content:space-between;color:#6d28d9;font-weight:700;"><span>Buyer Fee</span><span>₦${resolveRecordBuyerFee(invoice).toLocaleString('en-NG')}</span></div>` : ''}
      ${normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'pickup' ? `<div style="margin-top:6px;padding:8px 10px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:11.5px;font-weight:700;">${PICKUP_RECEIPT_NOTICE}</div>` : ''}
      <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:800;margin-top:8px;border-top:1px solid #e9d5ff;padding-top:8px;"><span>Total Paid / GRAND TOTAL</span><span>₦${Number(invoice.grand_total).toLocaleString('en-NG')}</span></div>
      ${normalizeDeliveryOption(invoice.deliveryOption ?? invoice.delivery_type, invoice.delivery_fee) === 'naznet_delivery' && invoice.delivery_fee > 0 ? `<div style="margin-top:6px;padding:8px 10px;border-radius:8px;background:#ffffff;border:1px solid #e9d5ff;font-size:12px;"><div style="display:flex;justify-content:space-between;font-weight:700;color:#047857;"><span>Shop will receive</span><span>₦${Math.max(0, Number(invoice.grand_total) - Number(invoice.delivery_fee) - resolveRecordBuyerFee(invoice)).toLocaleString('en-NG')}</span></div><div style="display:flex;justify-content:space-between;font-weight:700;color:#6d28d9;margin-top:2px;"><span>Naznet Delivery Earnings</span><span>₦${Number(invoice.delivery_fee).toLocaleString('en-NG')}</span></div></div>` : ''}
      <div style="display:flex;justify-content:space-between;margin-top:6px;font-weight:800;color:${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? '#dc2626' : invoice.escrow_claimed || invoice.escrow_status === 'released' || invoice.status === 'completed' || invoice.status === 'paid' ? '#059669' : invoice.status === 'pending_escrow' ? '#d97706' : '#dc2626'};"><span>BALANCE DUE</span><span>${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? '₦0 - REFUNDED TO BUYER' : invoice.escrow_claimed || invoice.escrow_status === 'released' || invoice.status === 'completed' || invoice.status === 'paid' ? '₦0 (COMPLETED ✓)' : invoice.status === 'pending_escrow' ? '₦0 (HELD IN ESCROW 🛡️)' : `₦${Number(invoice.balance_due).toLocaleString('en-NG')}`}</span></div>
      ${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? `<div style="display:flex;justify-content:space-between;margin-top:6px;font-weight:800;color:#dc2626;"><span>Amount Refunded</span><span>₦${Number(invoice.grand_total).toLocaleString('en-NG')} to Buyer Wallet</span></div>` : ''}
    </div>
    ${invoice.note ? `<p style="font-size:12px;color:#475569;margin-top:10px;"><strong>Note:</strong> ${invoice.note}</p>` : ''}
    <div class="footer" style="color:${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? '#dc2626' : '#059669'};">${isCancelledOrderStatus(invoice.status, invoice.escrow_status) ? 'Cancelled - Money Returned to Buyer' : '🛡️ Protected by Naznet Escrow'}</div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${invoice.invoice_number}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
