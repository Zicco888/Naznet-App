import React, { useState, useEffect } from 'react';
import {
  Store,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Search,
  ExternalLink,
  Copy,
  Check,
  AlertTriangle,
  Wallet,
  Package,
  KeyRound,
  Filter,
  Eye,
  MapPin,
  Phone,
  Building2,
  RefreshCw,
  UserCheck,
  BadgeAlert,
  FileCheck2,
  User,
  X,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  Merchant,
  MerchantRequest,
  MarketOrder,
  getMerchants,
  saveMerchants,
  getMerchantRequests,
  approveMerchantRequest,
  rejectMerchantRequest,
  getMarketOrders,
  saveMarketOrders,
} from '../../utils/marketStorage';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import {
  claimEscrowOrderAtomic,
  refundEscrow,
  fixMissingShopWithdrawalsInSupabase,
  FixMissingWithdrawalsResult,
  isCancelledOrderStatus,
  isClaimedOrDeliveredStatus,
} from '../../lib/shopWallet';
import {
  buildStaffAuthHeaders,
  getActiveStaffSession,
  recordStaffActionLog,
} from '../../lib/staffManagement';
import {
  calculateSellerFee,
  fetchTransactionChargeSettings,
  getCachedTransactionChargeSettings,
} from '../../lib/transactionCharges';
import {
  updateShopCacVerificationInSupabase,
} from '../../lib/nigeriaDirectory';
import {
  isMarketEscrowOrderRow,
  mapSupabaseRowToMarketOrder,
  safeAmount,
} from '../../lib/ordersEscrow';
import { getThumbnailUrl, getFullUrl } from '../../lib/imageOptimization';
import { resolveShopPhotoFields } from '../../lib/shopInvoices';
import { getShopClosedMeta, toggleShopOpenStatus } from '../../lib/shopStatus';
import { buildAppLink } from '../../config/appUrl';
import confetti from 'canvas-confetti';

import { doesRecordMatchBranch, getVendorBranchSupplements } from '../../lib/branchManagement';

interface MerchantsManagerProps {
  onNotify?: (msg: string) => void;
  branchFilter?: { id: string; branchName: string; branchCode: string; state: string } | null;
}

export const MerchantsManager: React.FC<MerchantsManagerProps> = ({ onNotify, branchFilter }) => {
  const [activeTab, setActiveTab] = useState<'pending' | 'merchants' | 'escrow'>('pending');
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [requests, setRequests] = useState<MerchantRequest[]>([]);
  const [orders, setOrders] = useState<MarketOrder[]>(() => getMarketOrders());
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [rejectionModalReq, setRejectionModalReq] = useState<MerchantRequest | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [revealedSecretKeys, setRevealedSecretKeys] = useState<Record<string, boolean>>({});
  const [isFixingWithdrawals, setIsFixingWithdrawals] = useState(false);
  const [fixWithdrawalsResult, setFixWithdrawalsResult] = useState<FixMissingWithdrawalsResult | null>(null);
  const [isRepairingDoubleRefunds, setIsRepairingDoubleRefunds] = useState(false);
  const [doubleRefundRepairResult, setDoubleRefundRepairResult] = useState<{
    success: boolean;
    message: string;
    cleanedDuplicateTxs?: number;
    fixedSellerCancelTxs?: number;
    markedCancelledOrders?: number;
    correctedUsers?: Array<{
      userId: string;
      name: string;
      phone: string;
      previousBalance: number;
      correctedBalance: number;
      delta: number;
    }>;
  } | null>(null);
  const [previewDocsShop, setPreviewDocsShop] = useState<{
    id: string;
    shopName: string;
    ownerName: string;
    logoUrl?: string;
    ownerPhotoUrl?: string;
    cacCertificateUrl?: string;
    cacVerified?: boolean;
    stallNumber?: string;
    location?: string;
  } | null>(null);
  const [isUpdatingCac, setIsUpdatingCac] = useState(false);
  const [processingOrderIds, setProcessingOrderIds] = useState<Record<string, 'release' | 'refund'>>({});
  const [escrowActionModal, setEscrowActionModal] = useState<{
    type: 'release' | 'refund';
    order: MarketOrder;
    grossShopEarnings: number;
    sellerFee: number;
    netSellerReceives: number;
    totalPaid: number;
  } | null>(null);
  const [showRepairConfirmModal, setShowRepairConfirmModal] = useState(false);
  const [escrowToast, setEscrowToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [togglingShopIds, setTogglingShopIds] = useState<Record<string, boolean>>({});
  const [shopStatusModal, setShopStatusModal] = useState<{
    shopId: string;
    shopName: string;
    nextIsOpen: boolean;
  } | null>(null);

  const showAdminToast = (text: string, type: 'success' | 'error' = 'success') => {
    setEscrowToast({ type, text });
    if (onNotify) onNotify(text);
    window.setTimeout(() => {
      setEscrowToast((prev) => (prev && prev.text === text ? null : prev));
    }, 6000);
  };

  const reload = async () => {
    // 1. Admin Pending MUST fetch ONLY from shops table:
    // supabase.from('shops').select('*, users(*)').eq('status', 'pending').order('created_at', {ascending: false})
    try {
      const ADMIN_SHOP_COLS =
        'id, owner_id, name, owner_name, phone, description, category, business_category, market_name, market, address, stall_number, state, cac, cac_rc_number, kyc_number, cac_verified, logo_url, owner_photo_url, cac_certificate_url, shop_balance, available_balance, pending_escrow, status, is_approved, created_at';
      const ADMIN_USER_COLS = 'id, full_name, name, phone, email, referred_by';

      let pendingList: any[] = [];
      let { data: rawShops, error } = await supabase
        .from('shops')
        .select(ADMIN_SHOP_COLS)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .range(0, 49);

      if (error) {
        const fb = await supabase
          .from('shops')
          .select('id, owner_id, name, phone, description, market_name, address, state, logo_url, owner_photo_url, cac_certificate_url, status, created_at')
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .range(0, 49);
        rawShops = fb.data as any;
      }

      if (rawShops && Array.isArray(rawShops)) {
        const ownerIds = Array.from(new Set(rawShops.map((s: any) => s.owner_id).filter(Boolean)));
        let userMap = new Map();
        if (ownerIds.length > 0) {
          const { data: usersData } = await supabase
            .from('users')
            .select(ADMIN_USER_COLS)
            .in('id', ownerIds);
          if (usersData) {
            userMap = new Map(usersData.map((u: any) => [u.id, u]));
          }
        }
        pendingList = rawShops.map((s: any) => ({
          ...s,
          users: userMap.get(s.owner_id) || null,
        }));
      }

      const branchSupMapPending = new Map(getVendorBranchSupplements().map((s) => [s.shopId, s]));
      const filteredPendingList = branchFilter
        ? pendingList.filter((shop: any) => {
            const sup = branchSupMapPending.get(String(shop.id));
            return doesRecordMatchBranch(
              {
                ...shop,
                vendorBranchId: shop.vendorBranchId || sup?.vendorBranchId,
                vendorBranchName: shop.vendorBranchName || sup?.vendorBranchName,
                vendorBranch: shop.vendorBranch || sup?.vendorBranch,
              },
              branchFilter
            );
          })
        : pendingList;

      const formattedPending: MerchantRequest[] = filteredPendingList.map((shop: any) => {
        const u = shop.users || {};
        const photos = resolveShopPhotoFields(shop);
        return {
          id: shop.id,
          shopName: shop.name,
          slug: (shop.name || 'Shop').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20),
          ownerName: shop.owner_name || u.full_name || u.name || 'Merchant Owner',
          phone: shop.phone || u.phone || '',
          businessType: shop.description || shop.category || 'General Merchandise',
          location: shop.market_name || shop.market || shop.address || 'Abuja, Nigeria',
          cac: shop.cac || '',
          kycNumber: shop.kyc_number || '',
          shopPhoto: photos.logoUrl || 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=800&auto=format&fit=crop&q=80',
          logoUrl: photos.logoUrl || undefined,
          ownerPhotoUrl: photos.ownerPhotoUrl || undefined,
          cacCertificateUrl: photos.cacCertificateUrl || undefined,
          cacVerified: Boolean(shop.cac_verified),
          stallNumber: shop.stall_number || undefined,
          marketName: shop.market_name || shop.market || undefined,
          state: shop.state || undefined,
          status: 'pending',
          referredBy: u.referred_by || 'Direct',
          createdAt: shop.created_at || new Date().toISOString(),
        };
      });

      setRequests(formattedPending);
    } catch (e) {
      console.log('Error fetching pending shops:', e);
      setRequests([]);
    }

    // 2. Fetch Active Merchants from shops table
    try {
      const ADMIN_SHOP_COLS =
        'id, owner_id, name, owner_name, phone, description, category, business_category, market_name, market, address, stall_number, state, cac, cac_rc_number, kyc_number, cac_verified, logo_url, owner_photo_url, cac_certificate_url, shop_balance, available_balance, pending_escrow, status, is_approved, isOpen, shop_open_state, closedAt, closedReason, created_at';
      let activeList: any[] = [];
      let { data: rawActive, error } = await supabase
        .from('shops')
        .select(ADMIN_SHOP_COLS)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .range(0, 49);

      if (error) {
        const fb = await supabase
          .from('shops')
          .select('id, owner_id, name, phone, description, market_name, address, state, logo_url, owner_photo_url, cac_certificate_url, shop_balance, status, created_at')
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .range(0, 49);
        rawActive = fb.data as any;
      }

      if (rawActive && Array.isArray(rawActive)) {
        const ownerIds = Array.from(new Set(rawActive.map((s: any) => s.owner_id).filter(Boolean)));
        let userMap = new Map();
        if (ownerIds.length > 0) {
          const { data: usersData } = await supabase
            .from('users')
            .select('id, full_name, name, phone, email, referred_by')
            .in('id', ownerIds);
          if (usersData) {
            userMap = new Map(usersData.map((u: any) => [u.id, u]));
          }
        }
        activeList = rawActive.map((s: any) => ({
          ...s,
          users: userMap.get(s.owner_id) || null,
        }));
      }

      // Fetch recent orders (full columns so secret keys, fees, refundProcessed & escrow_status are always present) & SHOP_WITHDRAW transactions
      const [{ data: dbOrders }, { data: withdrawTxs }] = await Promise.all([
        supabase
          .from('orders')
          .select('*')
          .order('created_at', { ascending: false })
          .range(0, 199),
        supabase
          .from('transactions')
          .select('user_id, amount, type, status')
          .eq('status', 'completed')
          .eq('type', 'SHOP_WITHDRAW')
          .range(0, 99),
      ]);

      const withdrawnByOwner: Record<string, number> = {};
      (withdrawTxs || []).forEach((t: any) => {
        if (!t.user_id) return;
        withdrawnByOwner[String(t.user_id)] =
          (withdrawnByOwner[String(t.user_id)] || 0) + Math.abs(Number(t.amount) || 0);
      });

      const branchSupMapActive = new Map(getVendorBranchSupplements().map((s) => [s.shopId, s]));
      const filteredActiveList = branchFilter
        ? activeList.filter((shop: any) => {
            const sup = branchSupMapActive.get(String(shop.id));
            return doesRecordMatchBranch(
              {
                ...shop,
                vendorBranchId: shop.vendorBranchId || sup?.vendorBranchId,
                vendorBranchName: shop.vendorBranchName || sup?.vendorBranchName,
                vendorBranch: shop.vendorBranch || sup?.vendorBranch,
              },
              branchFilter
            );
          })
        : activeList;

      const formattedActive: Merchant[] = filteredActiveList.map((shop: any) => {
        const u = shop.users || {};
        const shopOrders = (dbOrders || []).filter((o: any) => {
          if (o.shop_id && o.shop_id === shop.id) return true;
          if (o.merchant_id && shop.owner_id && o.merchant_id === shop.owner_id) return true;
          if (
            o.store_name &&
            shop.name &&
            String(o.store_name).trim().toLowerCase() === String(shop.name).trim().toLowerCase()
          ) {
            return true;
          }
          return false;
        });

        const isRowCancelled = (o: any) =>
          isCancelledOrderStatus(o.status, o.escrow_status) ||
          o.refundProcessed === true ||
          o.refund_processed === true;
        const isRowCompleted = (o: any) =>
          !isRowCancelled(o) &&
          isClaimedOrDeliveredStatus(o.status, o.escrow_status, o.escrow_claimed === true || o.is_claimed === true);

        const nonCancelledOrders = shopOrders.filter((o: any) => !isRowCancelled(o));
        const completedOrders = nonCancelledOrders.filter((o: any) => isRowCompleted(o));
        const pendingOrders = nonCancelledOrders.filter((o: any) => !isRowCompleted(o));

        const totalSalesVal = nonCancelledOrders.reduce(
          (sum: number, o: any) => sum + safeAmount(o.total_amount ?? o.escrow_amount ?? o.total, 0),
          0
        );
        const completedTotalVal = completedOrders.reduce(
          (sum: number, o: any) => sum + safeAmount(o.escrow_released_amount ?? o.total_amount ?? o.escrow_amount ?? o.total, 0),
          0
        );
        const pendingTotalVal = pendingOrders.reduce(
          (sum: number, o: any) => sum + safeAmount(o.total_amount ?? o.escrow_amount ?? o.total, 0),
          0
        );
        const ownerWithdrawn = shop.owner_id ? withdrawnByOwner[String(shop.owner_id)] || 0 : 0;
        const availableVal =
          shop.available_balance !== undefined && shop.available_balance !== null
            ? safeAmount(shop.available_balance, 0)
            : shop.shop_balance !== undefined && shop.shop_balance !== null
            ? safeAmount(shop.shop_balance, 0)
            : Math.max(0, completedTotalVal - ownerWithdrawn);

        const photos = resolveShopPhotoFields(shop);
        const closedMeta = getShopClosedMeta(shop);
        return {
          id: shop.id,
          shopName: shop.name,
          slug: (shop.name || 'Shop').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20),
          ownerId: shop.owner_id || u.id || shop.phone || 'merchant',
          ownerName: shop.owner_name || u.full_name || u.name || 'Merchant Owner',
          phone: shop.phone || u.phone || '',
          businessType: shop.description || shop.category || 'General Merchandise',
          location: shop.market_name || shop.market || shop.address || 'Abuja, Nigeria',
          cac: shop.cac || '',
          kycNumber: shop.kyc_number || '',
          shopPhoto: photos.logoUrl || 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=800&auto=format&fit=crop&q=80',
          logoUrl: photos.logoUrl || undefined,
          ownerPhotoUrl: photos.ownerPhotoUrl || undefined,
          cacCertificateUrl: photos.cacCertificateUrl || undefined,
          cacVerified: Boolean(shop.cac_verified),
          stallNumber: shop.stall_number || undefined,
          marketName: shop.market_name || shop.market || undefined,
          state: shop.state || undefined,
          rating: 5.0,
          totalSales: totalSalesVal,
          completedOrdersCount: completedOrders.length,
          deliveryFeeAbuja: 1000,
          deliveryFeeInterstate: 3000,
          pickupAddress: shop.market_name || shop.market || shop.address || 'Abuja, Nigeria',
          pickupNote: 'Pickup at store',
          pendingBalance: pendingTotalVal,
          availableBalance: availableVal,
          status: 'active',
          isOpen: closedMeta.isOpen,
          closedAt: closedMeta.closedAt,
          closedReason: closedMeta.closedReason,
          createdAt: shop.created_at || new Date().toISOString(),
        };
      });

      setMerchants(formattedActive);

      const allowedShopIds = new Set(formattedActive.map((m) => m.id));
      const allowedOwnerIds = new Set(formattedActive.map((m) => m.ownerId).filter(Boolean));
      const supabaseEscrowOrders: MarketOrder[] = (dbOrders || [])
        .filter((o: any) => isMarketEscrowOrderRow(o))
        .filter((o: any) => {
          if (!branchFilter) return true;
          if (o.shop_id && allowedShopIds.has(String(o.shop_id))) return true;
          if (o.merchant_id && allowedOwnerIds.has(String(o.merchant_id))) return true;
          return doesRecordMatchBranch(o, branchFilter);
        })
        .map((o: any) => mapSupabaseRowToMarketOrder(o));
      setOrders(supabaseEscrowOrders);
    } catch (e) {
      console.log('Error fetching active merchants:', e);
      setMerchants([]);
      setOrders([]);
    }
  };

  useEffect(() => {
    reload();
    const handleUpdate = () => reload();
    window.addEventListener('naznet_merchants_updated', handleUpdate);
    window.addEventListener('naznet_merchant_requests_updated', handleUpdate);
    window.addEventListener('naznet_market_orders_updated', handleUpdate);
    window.addEventListener('naznet_shop_status_updated', handleUpdate);
    return () => {
      window.removeEventListener('naznet_merchants_updated', handleUpdate);
      window.removeEventListener('naznet_merchant_requests_updated', handleUpdate);
      window.removeEventListener('naznet_market_orders_updated', handleUpdate);
      window.removeEventListener('naznet_shop_status_updated', handleUpdate);
    };
  }, [branchFilter?.id, branchFilter?.state]);

  const executeConfirmedShopStatusToggle = async () => {
    if (!shopStatusModal) return;
    const { shopId, shopName, nextIsOpen } = shopStatusModal;
    setShopStatusModal(null);
    setTogglingShopIds((prev) => ({ ...prev, [shopId]: true }));
    try {
      const res = await toggleShopOpenStatus({
        shopId,
        isOpen: nextIsOpen,
        closedReason: nextIsOpen ? '' : 'Closed by Admin',
        isAdmin: true,
      });
      if (!res.success) {
        showAdminToast(res.message || `Could not ${nextIsOpen ? 'open' : 'close'} ${shopName}.`, 'error');
        return;
      }
      setMerchants((prev) =>
        prev.map((m) =>
          m.id === shopId
            ? {
                ...m,
                isOpen: res.isOpen,
                closedAt: res.closedAt,
                closedReason: res.closedReason,
              }
            : m
        )
      );
      recordStaffActionLog(
        nextIsOpen ? 'Admin Opened Shop' : 'Admin Closed Shop',
        `${shopName} (${shopId}) set to ${nextIsOpen ? 'OPEN' : 'CLOSED'} by Admin`
      ).catch(() => {});
      showAdminToast(
        nextIsOpen
          ? `${shopName} is now OPEN and visible in Market.`
          : `${shopName} is now CLOSED and hidden from Market.`,
        'success'
      );
      await reload();
    } catch (err: any) {
      showAdminToast(err?.message || 'Failed to update shop status.', 'error');
    } finally {
      setTogglingShopIds((prev) => {
        const next = { ...prev };
        delete next[shopId];
        return next;
      });
    }
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const activeMerchants = merchants.filter((m) => m.status === 'active');
  const escrowOrders = orders.filter((o) => o.escrowStatus || o.secretKey);

  const isEscrowOrderCancelled = (o: MarketOrder) =>
    isCancelledOrderStatus(o.status, o.escrowStatus);
  const isEscrowOrderReleased = (o: MarketOrder) =>
    !isEscrowOrderCancelled(o) &&
    (isClaimedOrDeliveredStatus(o.status, o.escrowStatus, o.fundsReleased) ||
      o.fundsReleased === true);
  const isEscrowOrderPending = (o: MarketOrder) =>
    !isEscrowOrderCancelled(o) && !isEscrowOrderReleased(o);

  const activePendingEscrowOrders = escrowOrders.filter((o) => isEscrowOrderPending(o));

  // Escrow locked funds & Total Marketplace Sales recalculated live from non-cancelled orders
  const totalEscrowLocked = activePendingEscrowOrders.reduce(
    (sum, o) => sum + safeAmount(o.totalAmount ?? o.total ?? o.escrowAmount, 0),
    0
  );
  const totalMarketGmv = orders
    .filter((o) => !isEscrowOrderCancelled(o))
    .reduce((sum, o) => sum + safeAmount(o.totalAmount ?? o.total ?? o.escrowAmount, 0), 0);

  // Approve Merchant function MUST update SAME shops table by SAME id shown in list
  const handleApprove = async (shopId: string) => {
    const req = requests.find((r) => r.id === shopId);
    const shopName = req?.shopName || 'Merchant';

    // 1. Update shops table directly:
    const { error } = await supabase
      .from('shops')
      .update({ status: 'active', is_approved: true })
      .eq('id', shopId);

    if (error) {
      console.error('Approve error:', error);
      if (onNotify) onNotify(`Error: ${error.message}`);
      return;
    }

    // 2. Also update users table role
    try {
      if (req?.phone) {
        await supabase
          .from('users')
          .update({ role: 'merchant' })
          .eq('phone', req.phone);
      }
    } catch (e) {
      console.log('User role update note:', e);
    }

    // 3. Immediately remove from pending list and add to active merchants
    setRequests((prev) => prev.filter((r) => r.id !== shopId));
    if (req) {
      const approvedMerchant: Merchant = {
        id: req.id,
        shopName: req.shopName,
        slug: req.slug || req.shopName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20),
        ownerId: req.phone || 'merchant',
        ownerName: req.ownerName,
        phone: req.phone,
        businessType: req.businessType,
        location: req.location,
        cac: req.cac,
        kycNumber: req.kycNumber,
        shopPhoto: req.shopPhoto,
        logoUrl: req.logoUrl,
        ownerPhotoUrl: req.ownerPhotoUrl,
        cacCertificateUrl: req.cacCertificateUrl,
        cacVerified: req.cacVerified,
        stallNumber: req.stallNumber,
        marketName: req.marketName,
        state: req.state,
        rating: 5.0,
        totalSales: 0,
        completedOrdersCount: 0,
        deliveryFeeAbuja: 1000,
        deliveryFeeInterstate: 3000,
        pickupAddress: req.location || 'Abuja, Nigeria',
        pickupNote: 'Pickup at store',
        pendingBalance: 0,
        availableBalance: 0,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      setMerchants((prev) => [approvedMerchant, ...prev.filter((m) => m.id !== shopId)]);
    }

    // 4. Toast and confetti
    if (onNotify) onNotify(`${shopName} Approved!`);
    try {
      confetti({ particleCount: 60, spread: 55, origin: { y: 0.6 } });
    } catch {}

    // 5. Notify other components and sync
    window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
    window.dispatchEvent(new CustomEvent('naznet_merchant_requests_updated'));
    await reload();
  };

  // Reject Merchant function MUST update SAME shops table by SAME id
  const handleConfirmReject = async () => {
    if (!rejectionModalReq) return;
    const shopId = rejectionModalReq.id;
    const shopName = rejectionModalReq.shopName || 'Merchant';

    const { error } = await supabase
      .from('shops')
      .update({ status: 'rejected' })
      .eq('id', shopId);

    if (error) {
      console.error('Reject error:', error);
      if (onNotify) onNotify(`Error: ${error.message}`);
      return;
    }

    // Immediately remove from pending list
    setRequests((prev) => prev.filter((r) => r.id !== shopId));
    setRejectionModalReq(null);
    setRejectionReason('');

    if (onNotify) onNotify(`${shopName} Rejected.`);

    window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
    window.dispatchEvent(new CustomEvent('naznet_merchant_requests_updated'));
    await reload();
  };

  const handleToggleCacVerification = async (
    shopId: string,
    shopName: string,
    verified: boolean
  ) => {
    if (isUpdatingCac) return;
    setIsUpdatingCac(true);
    const res = await updateShopCacVerificationInSupabase(shopId, verified);
    setIsUpdatingCac(false);

    if (!res.success) {
      if (onNotify) onNotify(`CAC update error: ${res.error}`);
      return;
    }

    setRequests((prev) =>
      prev.map((r) => (r.id === shopId ? { ...r, cacVerified: verified } : r))
    );
    setMerchants((prev) =>
      prev.map((m) => (m.id === shopId ? { ...m, cacVerified: verified } : m))
    );
    setPreviewDocsShop((prev) =>
      prev && prev.id === shopId ? { ...prev, cacVerified: verified } : prev
    );

    if (onNotify) {
      onNotify(
        verified
          ? `CAC Certificate verified for ${shopName}`
          : `CAC Certificate marked unverified for ${shopName}`
      );
    }
    await reload();
  };

  const handleCopyStoreLink = (slug: string) => {
    const url = buildAppLink(`/store/${slug}`);
    navigator.clipboard.writeText(url);
    setCopiedSlug(slug);
    if (onNotify) onNotify(`Store link copied: ${url}`);
    setTimeout(() => setCopiedSlug(null), 2500);
  };

  const toggleRevealSecret = (orderId: string) => {
    setRevealedSecretKeys((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  // Open Custom Confirmation Modal for Admin Release (never use window.confirm — blocked in iframe)
  const openReleaseConfirmModal = async (order: MarketOrder) => {
    const orderKey = order.dbOrderId || order.id;
    if (processingOrderIds[orderKey]) return;
    if (!isEscrowOrderPending(order)) {
      showAdminToast('Already processed', 'error');
      return;
    }

    const totalPaid = safeAmount(order.totalAmount ?? order.total ?? order.escrowAmount, 0);
    const deliveryFee = safeAmount(order.deliveryFee ?? order.transportFee, 0);
    const buyerFee = safeAmount(order.buyerFee, 0);
    const grossShopEarnings =
      safeAmount(order.subtotal ?? order.escrowAmount, 0) ||
      Math.max(0, totalPaid - deliveryFee - buyerFee);

    const { settings: liveSettings } = await fetchTransactionChargeSettings().catch(() => ({
      settings: getCachedTransactionChargeSettings(),
    }));
    const feeCalc = calculateSellerFee(grossShopEarnings, liveSettings);

    setEscrowActionModal({
      type: 'release',
      order,
      grossShopEarnings,
      sellerFee: feeCalc.sellerFee,
      netSellerReceives: feeCalc.netSellerReceives,
      totalPaid,
    });
  };

  // Open Custom Confirmation Modal for Admin Refund (never use window.confirm — blocked in iframe)
  const openRefundConfirmModal = (order: MarketOrder) => {
    const orderKey = order.dbOrderId || order.id;
    if (processingOrderIds[orderKey]) return;
    if (!isEscrowOrderPending(order)) {
      showAdminToast('Already Refunded', 'error');
      return;
    }

    const totalPaid = safeAmount(order.totalAmount ?? order.total ?? order.escrowAmount, 0);
    const grossShopEarnings = safeAmount(order.subtotal ?? order.escrowAmount, totalPaid);

    setEscrowActionModal({
      type: 'refund',
      order,
      grossShopEarnings,
      sellerFee: 0,
      netSellerReceives: 0,
      totalPaid,
    });
  };

  // Execute confirmed Admin Release or Admin Refund with strict per-order lock
  const executeConfirmedEscrowAction = async () => {
    const modal = escrowActionModal;
    if (!modal) return;
    const { type, order, netSellerReceives, totalPaid } = modal;
    const targetRowId = order.dbOrderId || order.id;

    if (processingOrderIds[targetRowId]) return;

    setEscrowActionModal(null);
    setProcessingOrderIds((prev) => ({ ...prev, [targetRowId]: type }));

    try {
      const staff = getActiveStaffSession();
      const adminActor = staff?.staffCode || staff?.name || 'admin';
      const shopName = order.merchantShopName || 'Merchant';

      if (type === 'release') {
        const claimRes = await claimEscrowOrderAtomic({
          orderId: targetRowId,
          secretKeyInput: order.secretKey || '',
          shopId: order.shopId || '',
          ownerId: order.sellerId,
          enteredBy: adminActor,
          bypassSecretCheck: true,
        });

        if (!claimRes.success) {
          showAdminToast(claimRes.message || 'Already processed', 'error');
          await reload();
          return;
        }

        const creditedAmt = safeAmount(claimRes.amountCredited, netSellerReceives);
        const appliedSellerFee = safeAmount(claimRes.sellerFee, 0);
        const successMsg = `₦${creditedAmt.toLocaleString('en-NG')} Released to ${shopName} Successfully`;

        recordStaffActionLog(
          'Admin Escrow Release',
          `Admin released ₦${creditedAmt.toLocaleString('en-NG')} to ${shopName} (Order #${order.id}${appliedSellerFee > 0 ? `, Seller Fee: ₦${appliedSellerFee.toLocaleString('en-NG')}` : ''})`
        ).catch(() => {});

        showAdminToast(successMsg, 'success');
        window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
        window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
        await reload();
      } else {
        const refundRes = await refundEscrow({
          orderId: targetRowId,
          cancelledBy: 'admin',
          reason: 'Refunded by admin via Escrow Override',
        });

        if (!refundRes.success) {
          showAdminToast(refundRes.message || 'Already Refunded', 'error');
          await reload();
          return;
        }

        const refundedAmt = safeAmount(refundRes.refundedAmount, totalPaid);
        const successMsg = `₦${refundedAmt.toLocaleString('en-NG')} Refunded to Buyer Successfully`;

        recordStaffActionLog(
          'Admin Escrow Refund',
          `Admin refunded ₦${refundedAmt.toLocaleString('en-NG')} to Buyer ${order.customerName || 'Customer'} (Order #${order.id})`
        ).catch(() => {});

        showAdminToast(successMsg, 'success');
        window.dispatchEvent(new CustomEvent('naznet_market_orders_updated'));
        window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
        await reload();
      }
    } catch (err: any) {
      showAdminToast(err?.message || 'Escrow override failed. Please try again.', 'error');
    } finally {
      setProcessingOrderIds((prev) => {
        const next = { ...prev };
        delete next[targetRowId];
        return next;
      });
    }
  };

  // Admin One-Time Migration: Clean duplicate/negative refunds & recalculate affected Buyer Wallets
  const handleRepairDoubleRefunds = () => {
    if (isRepairingDoubleRefunds) return;
    setShowRepairConfirmModal(true);
  };

  const executeRepairDoubleRefunds = async () => {
    if (isRepairingDoubleRefunds) return;
    setShowRepairConfirmModal(false);
    setIsRepairingDoubleRefunds(true);
    try {
      const response = await fetch('/api/admin/repair-double-refunds', {
        method: 'POST',
        headers: buildStaffAuthHeaders({ 'Content-Type': 'application/json' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success) {
        const errMsg = data?.message || `Balance repair failed (HTTP ${response.status})`;
        setDoubleRefundRepairResult({ success: false, message: errMsg });
        showAdminToast(errMsg, 'error');
        return;
      }
      setDoubleRefundRepairResult({
        success: true,
        message: data.message || 'Balance repair completed successfully.',
        cleanedDuplicateTxs: Number(data.cleanedDuplicateTxs || 0),
        fixedSellerCancelTxs: Number(data.fixedSellerCancelTxs || 0),
        markedCancelledOrders: Number(data.markedCancelledOrders || 0),
        correctedUsers: Array.isArray(data.correctedUsers) ? data.correctedUsers : [],
      });
      showAdminToast(data.message || 'Double refunds repaired & balances corrected.', 'success');
      await reload();
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to run Double Refund Balance Repair.';
      setDoubleRefundRepairResult({ success: false, message: errMsg });
      showAdminToast(errMsg, 'error');
    } finally {
      setIsRepairingDoubleRefunds(false);
    }
  };

  // Admin Backfill: Fix Missing Shop Withdrawals
  const handleFixMissingShopWithdrawals = async () => {
    if (isFixingWithdrawals) return;
    setIsFixingWithdrawals(true);
    try {
      const result = await fixMissingShopWithdrawalsInSupabase();
      setFixWithdrawalsResult(result);
      if (onNotify) onNotify(result.message);
      if (result.refundedCount > 0) {
        try {
          confetti({ particleCount: 60, spread: 55, origin: { y: 0.6 } });
        } catch {}
      }
      await reload();
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to check missing shop withdrawals';
      setFixWithdrawalsResult({
        success: false,
        refundedCount: 0,
        totalRefunded: 0,
        refundedNames: [],
        message: errMsg,
      });
      if (onNotify) onNotify(errMsg);
    } finally {
      setIsFixingWithdrawals(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Multi-Vendor Highlights */}
      <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 border border-slate-800 rounded-3xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-[#AF2EBF]/20 text-[#AF2EBF]">
                <Store className="w-5 h-5" />
              </span>
              <h2 className="text-xl font-black text-white tracking-tight">
                Multi-Vendor Escrow Marketplace Manager
              </h2>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Approve merchant onboarding, manage physical market stores (Wuse, Terminus, Computer Village), monitor secret key delivery confirmations, and safeguard escrow funds.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleRepairDoubleRefunds}
              disabled={isRepairingDoubleRefunds}
              className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500 text-emerald-200 hover:text-slate-950 border border-emerald-500/40 text-xs font-black transition flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              title="Clean duplicate refund records and recalculate affected user wallet balances from verified transactions"
            >
              <ShieldCheck className={`w-3.5 h-3.5 ${isRepairingDoubleRefunds ? 'animate-spin' : ''}`} />
              <span>{isRepairingDoubleRefunds ? 'Repairing Balances...' : 'Fix Double Refunds & Repair Balances'}</span>
            </button>
            <button
              onClick={handleFixMissingShopWithdrawals}
              disabled={isFixingWithdrawals}
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-slate-950 border border-amber-500/40 text-xs font-black transition flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
              title="Reconcile shop withdrawals that deducted shop balance without crediting Main Wallet"
            >
              <Wallet className={`w-3.5 h-3.5 ${isFixingWithdrawals ? 'animate-spin' : ''}`} />
              <span>{isFixingWithdrawals ? 'Checking Withdrawals...' : 'Fix Missing Shop Withdrawals'}</span>
            </button>
            <button
              onClick={() => {
                window.open('/merchant-register', '_blank');
              }}
              className="px-3.5 py-2 rounded-xl bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white border border-purple-500/40 text-xs font-bold transition flex items-center gap-1.5"
            >
              <span>Onboarding Link</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={reload}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
              title="Refresh Data"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {escrowToast && (
          <div
            className={`mt-4 px-4 py-3 rounded-2xl border text-xs font-black flex items-center justify-between gap-2 shadow-lg ${
              escrowToast.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/60 text-emerald-200'
                : 'bg-rose-950/90 border-rose-500/60 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {escrowToast.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>{escrowToast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setEscrowToast(null)}
              className="text-[10px] opacity-75 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {fixWithdrawalsResult && (
          <div
            className={`mt-4 px-4 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
              fixWithdrawalsResult.success
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{fixWithdrawalsResult.message}</span>
            </div>
            <button
              onClick={() => setFixWithdrawalsResult(null)}
              className="text-[10px] opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {doubleRefundRepairResult && (
          <div
            className={`mt-3 px-4 py-3 rounded-2xl border text-xs ${
              doubleRefundRepairResult.success
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-black">{doubleRefundRepairResult.message}</div>
                  {doubleRefundRepairResult.success && (
                    <div className="text-[11px] opacity-85 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>Duplicate/bad refund rows cleaned: {doubleRefundRepairResult.cleanedDuplicateTxs ?? 0}</span>
                      <span>Seller cancel rows zeroed: {doubleRefundRepairResult.fixedSellerCancelTxs ?? 0}</span>
                      <span>Cancelled orders locked: {doubleRefundRepairResult.markedCancelledOrders ?? 0}</span>
                    </div>
                  )}
                  {Array.isArray(doubleRefundRepairResult.correctedUsers) &&
                    doubleRefundRepairResult.correctedUsers.length > 0 && (
                      <div className="mt-2 space-y-1 max-h-40 overflow-y-auto pr-1">
                        {doubleRefundRepairResult.correctedUsers.map((u) => (
                          <div
                            key={u.userId}
                            className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/60 border border-emerald-500/20 rounded-xl px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-bold text-white">
                              {u.name} {u.phone ? `(${u.phone})` : ''}
                            </span>
                            <span className="font-mono text-emerald-300">
                              ₦{Math.round(u.previousBalance).toLocaleString()} → ₦{Math.round(u.correctedBalance).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              </div>
              <button
                onClick={() => setDoubleRefundRepairResult(null)}
                className="text-[10px] opacity-70 hover:opacity-100 shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-2xl p-3.5">
            <span className="text-[11px] font-semibold text-slate-400 block">Pending Applications</span>
            <div className="text-xl font-black text-amber-400 mt-0.5">{pendingRequests.length}</div>
            <span className="text-[10px] text-slate-400">Requires physical store verification</span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-2xl p-3.5">
            <span className="text-[11px] font-semibold text-slate-400 block">Active Verified Merchants</span>
            <div className="text-xl font-black text-emerald-400 mt-0.5">{activeMerchants.length}</div>
            <span className="text-[10px] text-slate-400">Physical shopfronts</span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-2xl p-3.5">
            <span className="text-[11px] font-semibold text-slate-400 block">Locked in Escrow</span>
            <div className="text-xl font-black text-purple-300 mt-0.5">₦{totalEscrowLocked.toLocaleString()}</div>
            <span className="text-[10px] text-slate-400">Held pending secret keys</span>
          </div>

          <div className="bg-slate-950/60 border border-slate-800/80 rounded-2xl p-3.5">
            <span className="text-[11px] font-semibold text-slate-400 block">Total Marketplace Sales</span>
            <div className="text-xl font-black text-white mt-0.5">₦{totalMarketGmv.toLocaleString()}</div>
            <span className="text-[10px] text-slate-400">All-time volume</span>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          onClick={() => setActiveTab('pending')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
            activeTab === 'pending'
              ? 'bg-[#AF2EBF] text-white shadow-md'
              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Pending Applications</span>
          {pendingRequests.length > 0 && (
            <span className="bg-amber-500 text-slate-950 text-[10px] font-black px-1.5 py-0.2 rounded-full">
              {pendingRequests.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('merchants')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
            activeTab === 'merchants'
              ? 'bg-[#AF2EBF] text-white shadow-md'
              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <Store className="w-3.5 h-3.5" />
          <span>Active Merchants ({activeMerchants.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('escrow')}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
            activeTab === 'escrow'
              ? 'bg-[#AF2EBF] text-white shadow-md'
              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>Escrow & Secret Keys Audit</span>
          {escrowOrders.filter((o) => o.escrowStatus === 'pending_delivery').length > 0 && (
            <span className="bg-purple-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
              {escrowOrders.filter((o) => o.escrowStatus === 'pending_delivery').length}
            </span>
          )}
        </button>
      </div>

      {/* ================= TAB 1: PENDING REQUESTS ================= */}
      {activeTab === 'pending' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Reviewing <strong>{pendingRequests.length}</strong> new merchant application(s)
            </span>
            <span className="text-amber-400 font-semibold">Verification time SLA: 24 Hours</span>
          </div>

          {pendingRequests.length === 0 ? (
            <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-8 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <h4 className="text-sm font-black text-white">All Caught Up!</h4>
              <p className="text-xs text-slate-400">There are no pending merchant onboarding requests at this time.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingRequests.map((req) => (
                <div
                  key={req.id}
                  className="bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-sm space-y-4 hover:border-purple-500/40 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={getThumbnailUrl(req.shopPhoto)}
                        alt={req.shopName}
                        loading="lazy"
                        decoding="async"
                        className="w-14 h-14 rounded-2xl object-cover border border-slate-700 bg-slate-950"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src =
                            'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=800&auto=format&fit=crop&q=80';
                        }}
                      />
                      <div>
                        <h4 className="text-sm font-black text-white">{req.shopName}</h4>
                        <span className="text-[11px] text-purple-400 font-bold block">{req.businessType}</span>
                        <span className="text-[10px] text-slate-400 font-mono">Ref: #{req.id}</span>
                      </div>
                    </div>

                    <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-400 border border-amber-500/30 uppercase tracking-wide">
                      Pending Review
                    </span>
                  </div>

                  {/* Details grid */}
                  <div className="p-3 bg-slate-950/70 rounded-2xl border border-slate-800/80 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-400 flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Owner Name:</span>
                      </span>
                      <span className="font-bold text-white">{req.ownerName}</span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-slate-400 flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" />
                        <span>Naznet Phone:</span>
                      </span>
                      <span className="font-bold text-purple-300 font-mono">{req.phone}</span>
                    </div>

                    <div className="flex justify-between">
                      <span className="text-slate-400 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Market Location:</span>
                      </span>
                      <span className="font-bold text-amber-300 text-right max-w-[200px] truncate">
                        {req.location}
                      </span>
                    </div>

                    {req.cac && (
                      <div className="flex justify-between">
                        <span className="text-slate-400 flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5" />
                          <span>CAC Reg No:</span>
                        </span>
                        <span className="font-mono text-white">{req.cac}</span>
                      </div>
                    )}

                    {req.kycNumber && (
                      <div className="flex justify-between">
                        <span className="text-slate-400 flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>KYC NIN/BVN:</span>
                        </span>
                        <span className="font-mono text-emerald-400 font-bold">
                          {req.kycNumber.slice(0, 3)}••••{req.kycNumber.slice(-3)} (Provided)
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between pt-1 border-t border-slate-800 text-[10px] text-slate-400">
                      <span>Referred by: {req.referredBy || 'Direct'}</span>
                      <span>{new Date(req.createdAt).toLocaleDateString('en-GB')}</span>
                    </div>
                  </div>

                  {/* 3-Photo Verification Strip (Logo / Owner / CAC) */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5 text-center">
                      <div className="h-14 rounded-lg overflow-hidden bg-slate-900 flex items-center justify-center">
                        {req.logoUrl ? (
                          <img src={getThumbnailUrl(req.logoUrl)} alt="Logo" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <Store className="w-5 h-5 text-slate-500" />
                        )}
                      </div>
                      <span className="text-[9px] text-slate-400 font-bold block mt-1">Shop Logo</span>
                    </div>
                    <div className="bg-slate-950 border border-orange-500/40 rounded-xl p-1.5 text-center">
                      <div className="h-14 rounded-lg overflow-hidden bg-slate-900 flex items-center justify-center">
                        {req.ownerPhotoUrl ? (
                          <img src={getThumbnailUrl(req.ownerPhotoUrl)} alt="Owner" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <User className="w-5 h-5 text-slate-500" />
                        )}
                      </div>
                      <span className="text-[9px] text-orange-300 font-bold block mt-1">Owner Photo</span>
                    </div>
                    <div className="bg-slate-950 border border-slate-800 rounded-xl p-1.5 text-center">
                      <div className="h-14 rounded-lg overflow-hidden bg-slate-900 flex items-center justify-center">
                        {req.cacCertificateUrl ? (
                          <img src={getThumbnailUrl(req.cacCertificateUrl)} alt="CAC" loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        ) : (
                          <FileCheck2 className="w-5 h-5 text-slate-500" />
                        )}
                      </div>
                      <span className="text-[9px] text-slate-400 font-bold block mt-1">
                        {req.cacVerified ? 'CAC Verified' : req.cacCertificateUrl ? 'CAC Pending' : 'No CAC'}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDocsShop({
                          id: req.id,
                          shopName: req.shopName,
                          ownerName: req.ownerName,
                          logoUrl: req.logoUrl,
                          ownerPhotoUrl: req.ownerPhotoUrl,
                          cacCertificateUrl: req.cacCertificateUrl,
                          cacVerified: req.cacVerified,
                          stallNumber: req.stallNumber,
                          location: req.location,
                        })
                      }
                      className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs transition flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-purple-400" />
                      <span>Inspect Docs</span>
                    </button>

                    <button
                      onClick={() => handleApprove(req.id)}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs transition shadow-md shadow-emerald-950/40 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approve Merchant</span>
                    </button>

                    <button
                      onClick={() => {
                        setRejectionModalReq(req);
                        setRejectionReason('Physical store address verification incomplete.');
                      }}
                      className="px-4 py-2.5 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 border border-rose-800/50 text-rose-300 hover:text-white font-bold text-xs transition flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 2: ACTIVE MERCHANTS ================= */}
      {activeTab === 'merchants' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs text-slate-400">
              Showing <strong>{activeMerchants.length}</strong> verified marketplace merchants
            </span>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search shop name, market, owner..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 bg-slate-900 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF] w-64"
              />
            </div>
          </div>

          <div className="overflow-x-auto bg-slate-900 border border-slate-800 rounded-3xl shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4 rounded-l-2xl">Shop & Market Location</th>
                  <th className="py-3 px-4">Owner & Phone</th>
                  <th className="py-3 px-4">Store Link</th>
                  <th className="py-3 px-4">Photos &amp; CAC</th>
                  <th className="py-3 px-4">Pending (Escrow)</th>
                  <th className="py-3 px-4">Available Balance</th>
                  <th className="py-3 px-4">Total Sales</th>
                  <th className="py-3 px-4 rounded-r-2xl text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {activeMerchants
                  .filter(
                    (m) =>
                      m.shopName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                      m.ownerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
                      m.location.toLowerCase().includes(searchQuery.toLowerCase())
                  )
                  .map((merch) => {
                    const isCopied = copiedSlug === merch.slug;
                    return (
                      <tr key={merch.id} className="hover:bg-slate-800/30 transition">
                        {/* Shop & Location */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <img
                              src={getThumbnailUrl(merch.logoUrl || merch.shopPhoto)}
                              alt={merch.shopName}
                              loading="lazy"
                              decoding="async"
                              className="w-10 h-10 rounded-xl object-cover bg-slate-950 shrink-0"
                            />
                            <div>
                              <span className="font-black text-white block">{merch.shopName}</span>
                              <span className="text-[10px] text-amber-300 flex items-center gap-1 mt-0.5">
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span className="truncate max-w-[160px]">{merch.location}</span>
                              </span>
                            </div>
                          </div>
                        </td>

                        {/* Owner & Phone */}
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-200 block">{merch.ownerName}</span>
                          <span className="text-[11px] text-purple-400 font-mono">{merch.phone}</span>
                        </td>

                        {/* Store Link */}
                        <td className="py-3 px-4">
                          <button
                            onClick={() => handleCopyStoreLink(merch.slug)}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-purple-300 text-[11px] font-mono transition"
                            title="Copy Store URL"
                          >
                            <span>/store/{merch.slug}</span>
                            {isCopied ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </td>

                        {/* Photos & CAC Verification */}
                        <td className="py-3 px-4">
                          <div className="flex flex-col items-start gap-1">
                            {merch.cacVerified ? (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                CAC Verified
                              </span>
                            ) : merch.cacCertificateUrl ? (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                CAC Uploaded (Pending)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-800 text-slate-400">
                                No CAC Uploaded
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDocsShop({
                                  id: merch.id,
                                  shopName: merch.shopName,
                                  ownerName: merch.ownerName,
                                  logoUrl: merch.logoUrl,
                                  ownerPhotoUrl: merch.ownerPhotoUrl,
                                  cacCertificateUrl: merch.cacCertificateUrl,
                                  cacVerified: merch.cacVerified,
                                  stallNumber: merch.stallNumber,
                                  location: merch.location,
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-600/20 hover:bg-purple-600 text-purple-200 hover:text-white text-[10px] font-bold border border-purple-500/30 transition cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Inspect / Verify CAC</span>
                            </button>
                          </div>
                        </td>

                        {/* Pending Escrow */}
                        <td className="py-3 px-4">
                          <span className="font-black text-amber-300 font-mono">
                            ₦{(merch.pendingBalance || 0).toLocaleString()}
                          </span>
                          <span className="text-[9px] text-slate-500 block">Requires secret key</span>
                        </td>

                        {/* Available Balance */}
                        <td className="py-3 px-4">
                          <span className="font-black text-emerald-400 font-mono">
                            ₦{(merch.availableBalance || 0).toLocaleString()}
                          </span>
                          <span className="text-[9px] text-slate-500 block">Ready for payout</span>
                        </td>

                        {/* Total Sales */}
                        <td className="py-3 px-4">
                          <span className="font-bold text-white font-mono">
                            ₦{(merch.totalSales || 0).toLocaleString()}
                          </span>
                          <span className="text-[9px] text-slate-400 block">
                            {merch.completedOrdersCount || 0} completed orders
                          </span>
                        </td>

                        {/* Status [OPEN / CLOSED] + Admin Toggle */}
                        <td className="py-3 px-4 text-right">
                          {(() => {
                            const shopCurrentlyOpen = merch.isOpen !== false;
                            const isTogglingThis = Boolean(togglingShopIds[merch.id]);
                            return (
                              <div className="inline-flex flex-col items-end gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                                    shopCurrentlyOpen
                                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                  }`}
                                >
                                  {shopCurrentlyOpen ? (
                                    <>
                                      <Unlock className="w-2.5 h-2.5" />
                                      <span>OPEN</span>
                                    </>
                                  ) : (
                                    <>
                                      <Lock className="w-2.5 h-2.5" />
                                      <span>CLOSED</span>
                                    </>
                                  )}
                                </span>
                                {!shopCurrentlyOpen && merch.closedReason && (
                                  <span className="text-[9px] text-rose-300/80 max-w-[130px] truncate">
                                    {merch.closedReason}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={isTogglingThis}
                                  onClick={() =>
                                    setShopStatusModal({
                                      shopId: merch.id,
                                      shopName: merch.shopName,
                                      nextIsOpen: !shopCurrentlyOpen,
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black border transition cursor-pointer disabled:opacity-50 ${
                                    shopCurrentlyOpen
                                      ? 'bg-rose-600/20 hover:bg-rose-600 text-rose-200 hover:text-white border-rose-500/40'
                                      : 'bg-emerald-600/20 hover:bg-emerald-600 text-emerald-200 hover:text-white border-emerald-500/40'
                                  }`}
                                >
                                  {isTogglingThis ? (
                                    <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                                  ) : shopCurrentlyOpen ? (
                                    <Lock className="w-2.5 h-2.5" />
                                  ) : (
                                    <Unlock className="w-2.5 h-2.5" />
                                  )}
                                  <span>
                                    {isTogglingThis
                                      ? 'Updating...'
                                      : shopCurrentlyOpen
                                      ? 'Close Shop'
                                      : 'Open Shop'}
                                  </span>
                                </button>
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: ESCROW & SECRET KEYS AUDIT ================= */}
      {activeTab === 'escrow' && (
        <div className="space-y-4">
          <div className="p-4 bg-purple-950/40 border border-purple-800/60 rounded-2xl flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-purple-300" />
              <div>
                <h4 className="text-xs font-black text-white">48-Hour Escrow Protection System</h4>
                <p className="text-[11px] text-purple-300">
                  Buyer funds remain safely locked until the customer enters the 6-digit Secret Key or inspects delivery.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-amber-300">
              {activePendingEscrowOrders.length} Active Orders In Escrow
            </span>
          </div>

          <div className="overflow-x-auto bg-slate-900 border border-slate-800 rounded-3xl shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4 rounded-l-2xl">Order ID & Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Merchant</th>
                  <th className="py-3 px-4">Delivery Option</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Secret Key</th>
                  <th className="py-3 px-4">Escrow Status</th>
                  <th className="py-3 px-4 rounded-r-2xl text-right">Admin Override</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {escrowOrders.map((ord) => {
                  const orderKey = ord.dbOrderId || ord.id;
                  const isCancelled = isEscrowOrderCancelled(ord);
                  const isReleased = isEscrowOrderReleased(ord);
                  const isPending = !isCancelled && !isReleased;
                  const isRevealed = revealedSecretKeys[orderKey];
                  const rowProcessing = processingOrderIds[orderKey];

                  return (
                    <tr key={orderKey} className="hover:bg-slate-800/30 transition">
                      {/* Order ID */}
                      <td className="py-3 px-4 font-mono font-bold text-white">
                        <span>#{ord.id}</span>
                        <span className="text-[10px] text-slate-400 block font-normal">{ord.date}</span>
                      </td>

                      {/* Customer */}
                      <td className="py-3 px-4">
                        <span className="font-bold text-white block">{ord.customerName}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{ord.customerPhone}</span>
                      </td>

                      {/* Merchant */}
                      <td className="py-3 px-4">
                        <span className="font-bold text-purple-300 block">{ord.merchantShopName || 'Naznet Direct'}</span>
                        <span className="text-[10px] text-slate-400">{ord.merchantLocation}</span>
                      </td>

                      {/* Delivery Option */}
                      <td className="py-3 px-4">
                        {ord.deliveryOption === 'pickup' ? (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-blue-500/20 text-blue-300 border border-blue-500/30">
                            Store Pickup (FREE)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-purple-500/20 text-purple-300 border border-purple-500/30">
                            Doorstep (+₦{ord.deliveryFee?.toLocaleString()})
                          </span>
                        )}
                      </td>

                      {/* Amount */}
                      <td className="py-3 px-4 font-mono font-black text-amber-300">
                        ₦{ord.total.toLocaleString()}
                      </td>

                      {/* Secret Key with Reveal Toggle */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-black text-xs px-2 py-1 rounded bg-slate-950 border border-slate-700 text-purple-300 tracking-wider">
                            {isRevealed ? ord.secretKey || '------' : '••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleRevealSecret(orderKey)}
                            className="p-1 text-slate-400 hover:text-white cursor-pointer"
                            title={isRevealed ? 'Hide Secret Key' : 'Reveal Secret Key'}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      {/* Escrow Status */}
                      <td className="py-3 px-4">
                        {isPending ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-400 border border-amber-500/30">
                            Pending Key Release
                          </span>
                        ) : isReleased ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            Released to Merchant
                          </span>
                        ) : isCancelled ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/30">
                            Cancelled
                          </span>
                        ) : ord.escrowStatus === 'disputed' ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-400 border border-rose-500/30">
                            Disputed / Reviewing
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400">
                            {ord.status}
                          </span>
                        )}
                      </td>

                      {/* Admin Override Actions */}
                      <td className="py-3 px-4 text-right">
                        {isPending ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(rowProcessing)}
                              onClick={() => openReleaseConfirmModal(ord)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600/30 hover:bg-emerald-600 text-emerald-200 hover:text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Force Release to Merchant"
                            >
                              {rowProcessing === 'release' ? 'Processing...' : 'Release'}
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(rowProcessing)}
                              onClick={() => openRefundConfirmModal(ord)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600/30 hover:bg-rose-600 text-rose-200 hover:text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              title="Refund to Buyer"
                            >
                              {rowProcessing === 'refund' ? 'Processing...' : 'Refund'}
                            </button>
                          </div>
                        ) : isReleased ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Released</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-800 text-slate-400 border border-slate-700">
                            <XCircle className="w-3 h-3" />
                            <span>Cancelled</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reject Modal Dialog */}
      {rejectionModalReq && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-sm font-black text-white">Reject Merchant Request</h3>
            </div>

            <p className="text-xs text-slate-300">
              Please specify the reason for rejecting <strong>{rejectionModalReq.shopName}</strong> ({rejectionModalReq.ownerName}).
            </p>

            <textarea
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="e.g. Incomplete market stall registration or unable to verify phone line."
              className="w-full p-3 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setRejectionModalReq(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3-Photo & CAC Verification Inspection Modal */}
      {previewDocsShop && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#0F0826] border border-purple-600/50 rounded-3xl p-5 max-w-2xl w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#ff6b00]" />
                  <span>{previewDocsShop.shopName} — Photos &amp; CAC Verification</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Owner: {previewDocsShop.ownerName}
                  {previewDocsShop.location ? ` • ${previewDocsShop.location}` : ''}
                  {previewDocsShop.stallNumber ? ` • Stall ${previewDocsShop.stallNumber}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDocsShop(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* 1. Shop Logo */}
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5 space-y-2 text-center">
                <div className="h-40 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                  {previewDocsShop.logoUrl ? (
                    <img
                      src={getFullUrl(previewDocsShop.logoUrl)}
                      alt="Shop Logo"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">No Shop Logo</span>
                  )}
                </div>
                <span className="text-[11px] font-bold text-slate-300 block">1. Shop Logo</span>
              </div>

              {/* 2. Shop Owner Photo */}
              <div className="bg-slate-950 border-2 border-[#ff6b00]/60 rounded-2xl p-2.5 space-y-2 text-center">
                <div className="h-40 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                  {previewDocsShop.ownerPhotoUrl ? (
                    <img
                      src={getFullUrl(previewDocsShop.ownerPhotoUrl)}
                      alt="Shop Owner"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">No Owner Photo</span>
                  )}
                </div>
                <span className="text-[11px] font-bold text-orange-300 block">2. Shop Owner Photo</span>
              </div>

              {/* 3. CAC Certificate */}
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5 space-y-2 text-center">
                <div className="h-40 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                  {previewDocsShop.cacCertificateUrl ? (
                    <img
                      src={getFullUrl(previewDocsShop.cacCertificateUrl)}
                      alt="CAC Certificate"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">CAC Not Uploaded Yet</span>
                  )}
                </div>
                <div className="flex items-center justify-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-300">3. CAC Certificate</span>
                  {previewDocsShop.cacVerified ? (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-emerald-500/20 text-emerald-300">
                      Verified
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500/20 text-amber-300">
                      Pending
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <div className="text-[11px] text-slate-400">
                Status:{' '}
                <strong className={previewDocsShop.cacVerified ? 'text-emerald-400' : 'text-amber-300'}>
                  {previewDocsShop.cacVerified ? 'CAC Verified (Green Badge)' : 'Pending Verification'}
                </strong>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUpdatingCac}
                  onClick={() =>
                    handleToggleCacVerification(
                      previewDocsShop.id,
                      previewDocsShop.shopName,
                      false
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject / Revoke CAC</span>
                </button>
                <button
                  type="button"
                  disabled={isUpdatingCac}
                  onClick={() =>
                    handleToggleCacVerification(
                      previewDocsShop.id,
                      previewDocsShop.shopName,
                      true
                    )
                  }
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isUpdatingCac ? 'Saving...' : 'Approve / Verify CAC'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Admin Escrow Override Confirmation Modal (Release / Refund) */}
      {escrowActionModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div
                className={`flex items-center gap-2 ${
                  escrowActionModal.type === 'release' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {escrowActionModal.type === 'release' ? (
                  <ShieldCheck className="w-5 h-5" />
                ) : (
                  <AlertTriangle className="w-5 h-5" />
                )}
                <h3 className="text-sm font-black text-white">
                  {escrowActionModal.type === 'release'
                    ? 'Confirm Admin Escrow Release'
                    : 'Confirm Admin Escrow Refund'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEscrowActionModal(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {escrowActionModal.type === 'release' ? (
              <>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Release{' '}
                  <strong className="text-emerald-300 font-mono">
                    ₦{escrowActionModal.grossShopEarnings.toLocaleString('en-NG')}
                  </strong>{' '}
                  to <strong className="text-white">{escrowActionModal.order.merchantShopName || 'Merchant'}</strong>?
                  This will pay Seller and complete order{' '}
                  <span className="font-mono text-purple-300">#{escrowActionModal.order.id}</span>. Are you sure?
                </p>

                <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Shop Earnings (Product Subtotal)</span>
                    <span className="font-mono text-white font-bold">
                      ₦{escrowActionModal.grossShopEarnings.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Naznet Seller Fee (Tiered)</span>
                    <span className="font-mono text-amber-300 font-bold">
                      - ₦{escrowActionModal.sellerFee.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-800">
                    <span className="font-bold text-slate-200">Seller Wallet Will Receive</span>
                    <span className="font-mono text-emerald-400 font-black text-sm">
                      ₦{escrowActionModal.netSellerReceives.toLocaleString('en-NG')}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Refund{' '}
                  <strong className="text-rose-300 font-mono">
                    ₦{escrowActionModal.totalPaid.toLocaleString('en-NG')}
                  </strong>{' '}
                  to Buyer? This will cancel order{' '}
                  <span className="font-mono text-purple-300">#{escrowActionModal.order.id}</span> and return full money
                  to Buyer.
                </p>

                <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Buyer</span>
                    <span className="text-white font-bold">
                      {escrowActionModal.order.customerName}{' '}
                      {escrowActionModal.order.customerPhone ? `(${escrowActionModal.order.customerPhone})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Merchant</span>
                    <span className="text-purple-300 font-bold">
                      {escrowActionModal.order.merchantShopName || 'Naznet Market'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-800">
                    <span className="font-bold text-slate-200">Full Refund to Buyer Wallet</span>
                    <span className="font-mono text-emerald-400 font-black text-sm">
                      +₦{escrowActionModal.totalPaid.toLocaleString('en-NG')}
                    </span>
                  </div>
                </div>
              </>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEscrowActionModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedEscrowAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-black transition cursor-pointer ${
                  escrowActionModal.type === 'release'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {escrowActionModal.type === 'release' ? 'Yes, Release' : 'Yes, Refund'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Double Refund Balance Repair Confirmation Modal */}
      {showRepairConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-emerald-400">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="text-sm font-black text-white">Fix Double Refunds & Repair Balances</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRepairConfirmModal(false)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will remove duplicate or erroneous refund entries, lock cancelled orders with{' '}
              <span className="font-mono text-emerald-300">refundProcessed = true</span>, recalculate affected Buyer
              wallet balances from verified transactions, and log a balance correction entry.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowRepairConfirmModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeRepairDoubleRefunds}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition cursor-pointer"
              >
                Yes, Run Repair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Shop Open / Close Confirmation Modal */}
      {shopStatusModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div
                className={`flex items-center gap-2 ${
                  shopStatusModal.nextIsOpen ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {shopStatusModal.nextIsOpen ? (
                  <Unlock className="w-5 h-5" />
                ) : (
                  <Lock className="w-5 h-5" />
                )}
                <h3 className="text-sm font-black text-white">
                  {shopStatusModal.nextIsOpen ? 'Open Shop?' : 'Close / Lock Shop?'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShopStatusModal(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {shopStatusModal.nextIsOpen ? (
                <>
                  Open <span className="font-black text-white">{shopStatusModal.shopName}</span>? Its shop card and
                  products will immediately appear in Market and Search again.
                </>
              ) : (
                <>
                  Close <span className="font-black text-white">{shopStatusModal.shopName}</span>? All its products
                  and shop card will be hidden from Market until opened again. Pending escrow orders can still be
                  processed.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShopStatusModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedShopStatusToggle}
                className={`px-4 py-2 rounded-xl text-white text-xs font-black transition cursor-pointer ${
                  shopStatusModal.nextIsOpen
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {shopStatusModal.nextIsOpen ? 'Yes, Open Shop' : 'Yes, Close Shop'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
