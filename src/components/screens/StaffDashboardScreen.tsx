import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { NaznetLogo } from '../common/NaznetLogo';
import {
  ShieldCheck,
  ShieldAlert,
  LogOut,
  Users,
  Store,
  Truck,
  Wallet,
  MessageSquare,
  Bike,
  Megaphone,
  PackageCheck,
  Gift,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Loader2,
  MapPin,
  Phone,
  Lock,
  AlertTriangle,
  Send,
  Trash2,
  Plus,
  ShoppingBag,
  KeyRound,
  ArrowRight,
  Ban,
  Building2,
  Eye,
  Edit3,
  X,
  FileText,
  Filter,
} from 'lucide-react';
import {
  MarketingCampaignItem,
  ReferredVendorRecord,
  RefundEscalation,
  RiderOrderAssignment,
  StaffDashboardSection,
  StaffProfile,
  canStaffAccessSection,
  clearActiveStaffSession,
  fetchAllReferredVendors,
  fetchStaffListFromServer,
  filterVendorsForStaff,
  getActiveStaffSession,
  getMarketingCampaigns,
  getRefundEscalations,
  getRiderOrderAssignments,
  getStaffRoleDefinition,
  isSuperAdminRole,
  recordStaffActionLog,
  saveMarketingCampaigns,
  saveRefundEscalations,
  saveRiderOrderAssignment,
  verifyActiveStaffSession,
} from '../../lib/staffManagement';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import { StaffManagementPanel } from '../admin/StaffManagementPanel';
import { BranchManagementPanel } from '../admin/BranchManagementPanel';
import { MerchantsManager } from '../admin/MerchantsManager';
import { SupportChats } from '../admin/SupportChats';
import { DeliveryChargesSettings } from '../admin/DeliveryChargesSettings';
import { ProfitWithdrawal } from '../admin/ProfitWithdrawal';
import { TransactionChargesSettings } from '../admin/TransactionChargesSettings';
import { StaffCommissionPayoutsReport } from '../admin/StaffCommissionPayoutsReport';
import { StaffWalletEarningsPanel } from '../staff/StaffWalletEarningsPanel';
import { claimEscrowOrderAtomic, refundEscrow } from '../../lib/shopWallet';
import { doesRecordMatchBranch } from '../../lib/branchManagement';
import {
  NaznetDeliveryEarning,
  fetchNaznetDeliveryEarnings,
} from '../../lib/deliverySettings';
import { normalizeMarketCategory } from '../../data/productCategories';

interface NavTabMeta {
  id: StaffDashboardSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_STAFF_TABS: NavTabMeta[] = [
  { id: 'overview', label: 'Overview', icon: ShieldCheck },
  { id: 'branch_management', label: 'Branch Management', icon: Building2 },
  { id: 'staff_management', label: 'Staff Management', icon: Users },
  { id: 'vendors', label: 'Market Shops', icon: Store },
  { id: 'verification_kyc', label: 'CAC / NIN Verification', icon: FileText },
  { id: 'orders_all', label: 'All Orders', icon: ShoppingBag },
  { id: 'users_all', label: 'Users', icon: Users },
  { id: 'delivery_orders', label: 'Naznet Deliveries', icon: Truck },
  { id: 'delivery_earnings', label: 'Delivery Earnings', icon: Wallet },
  { id: 'delivery_prices', label: 'Delivery Prices', icon: Lock },
  { id: 'naznet_withdraw', label: 'Naznet Withdraw', icon: Lock },
  { id: 'finance_escrow', label: 'Escrow & Finance', icon: Wallet },
  { id: 'support_chats', label: 'Support & Disputes', icon: MessageSquare },
  { id: 'rider_deliveries', label: 'My Assigned Deliveries', icon: Bike },
  { id: 'marketing_hub', label: 'Banners & Promos', icon: Megaphone },
  { id: 'product_moderation', label: 'Inventory & Products', icon: PackageCheck },
  { id: 'my_referrals', label: 'My Earnings & Wallet', icon: Gift },
];

export const StaffDashboardScreen: React.FC = () => {
  const { navigateTo } = useApp();
  const [staff, setStaff] = useState<StaffProfile | null>(() => getActiveStaffSession());
  const [activeSection, setActiveSection] = useState<StaffDashboardSection>(() => {
    const s = getActiveStaffSession();
    return s ? getStaffRoleDefinition(s.role).defaultSection : 'overview';
  });
  const [toast, setToast] = useState<string | null>(null);

  // Role-specific live data
  const [referredVendors, setReferredVendors] = useState<ReferredVendorRecord[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [shopsList, setShopsList] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [productsList, setProductsList] = useState<any[]>([]);
  const [shopWallets, setShopWallets] = useState<any[]>([]);
  const [walletTransactions, setWalletTransactions] = useState<any[]>([]);
  const [ridersList, setRidersList] = useState<StaffProfile[]>([]);
  const [deliveryEarnings, setDeliveryEarnings] = useState<NaznetDeliveryEarning[]>([]);
  const [totalDeliveryEarnings, setTotalDeliveryEarnings] = useState<number>(0);
  const [riderAssignments, setRiderAssignments] = useState<Record<string, RiderOrderAssignment>>(() =>
    getRiderOrderAssignments()
  );
  const [refundEscalations, setRefundEscalations] = useState<RefundEscalation[]>(() =>
    getRefundEscalations()
  );
  const [campaigns, setCampaigns] = useState<MarketingCampaignItem[]>(() => getMarketingCampaigns());
  const [loadingData, setLoadingData] = useState(false);

  // Inventory Manager controls (Low stock filter, Add Stock, Edit Price)
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [stockDeltaMap, setStockDeltaMap] = useState<Record<string, string>>({});
  const [priceEditMap, setPriceEditMap] = useState<Record<string, string>>({});
  const [savingProductId, setSavingProductId] = useState<string | null>(null);

  // Finance Officer Escrow Release / Refund confirm modal
  const [financeEscrowConfirm, setFinanceEscrowConfirm] = useState<{
    order: any;
    action: 'release' | 'refund';
  } | null>(null);
  const [financeBusyId, setFinanceBusyId] = useState<string | null>(null);

  // Verification Officer CAC / NIN workflow
  const [kycFilter, setKycFilter] = useState<'pending' | 'all'>('pending');
  const [verifyPreviewShop, setVerifyPreviewShop] = useState<any | null>(null);
  const [rejectKycShop, setRejectKycShop] = useState<any | null>(null);
  const [rejectKycReason, setRejectKycReason] = useState('');
  const [kycBusyId, setKycBusyId] = useState<string | null>(null);

  // Rider escrow code verification inputs per order
  const [escrowInputs, setEscrowInputs] = useState<Record<string, string>>({});
  const [riderActionMsg, setRiderActionMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  // Support Refund Escalation form
  const [escOrderId, setEscOrderId] = useState('');
  const [escCustomerName, setEscCustomerName] = useState('');
  const [escCustomerPhone, setEscCustomerPhone] = useState('');
  const [escAmount, setEscAmount] = useState('');
  const [escReason, setEscReason] = useState('');

  // Marketing campaign form
  const [campType, setCampType] = useState<'banner' | 'promo' | 'notification'>('banner');
  const [campTitle, setCampTitle] = useState('');
  const [campMessage, setCampMessage] = useState('');
  const [campPromoCode, setCampPromoCode] = useState('');
  const [campDiscount, setCampDiscount] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  // Verify live staff session & suspend check on mount
  useEffect(() => {
    let active = true;
    verifyActiveStaffSession().then((res) => {
      if (!active) return;
      if (!res.valid || !res.staff) {
        setStaff(null);
        navigateTo('staff_login');
        return;
      }
      setStaff(res.staff);
      const roleDef = getStaffRoleDefinition(res.staff.role);
      setActiveSection((curr) => (roleDef.allowedSections.includes(curr) ? curr : roleDef.defaultSection));
    });
    return () => {
      active = false;
    };
  }, [navigateTo]);

  // Keep rider assignments, refund escalations, and campaigns synced
  useEffect(() => {
    const syncLocal = () => {
      setRiderAssignments(getRiderOrderAssignments());
      setRefundEscalations(getRefundEscalations());
      setCampaigns(getMarketingCampaigns());
    };
    window.addEventListener('naznet_rider_assignments_updated', syncLocal);
    window.addEventListener('naznet_refund_escalations_updated', syncLocal);
    window.addEventListener('naznet_marketing_campaigns_updated', syncLocal);
    return () => {
      window.removeEventListener('naznet_rider_assignments_updated', syncLocal);
      window.removeEventListener('naznet_refund_escalations_updated', syncLocal);
      window.removeEventListener('naznet_marketing_campaigns_updated', syncLocal);
    };
  }, []);

  // Load ONLY the data allowed for the active role + section
  const loadSectionData = useCallback(async () => {
    if (!staff) return;
    setLoadingData(true);
    try {
      // Every staff member can see their own vendor referrals
      const allRef = await fetchAllReferredVendors();
      setReferredVendors(filterVendorsForStaff(allRef, staff.id, staff.staffCode));

      if (
        (activeSection === 'orders_all' ||
          activeSection === 'delivery_orders' ||
          activeSection === 'rider_deliveries' ||
          activeSection === 'finance_escrow' ||
          activeSection === 'overview') &&
        canStaffAccessSection(staff.role, activeSection)
      ) {
        const { data } = await supabase
          .from('orders')
          .select('*')
          .order('created', { ascending: false })
          .limit(120);
        if (Array.isArray(data)) setOrders(data);
      }

      if (
        (activeSection === 'delivery_orders' || activeSection === 'overview') &&
        canStaffAccessSection(staff.role, activeSection)
      ) {
        const staffRes = await fetchStaffListFromServer();
        if (staffRes.success) {
          const allActiveRiders = staffRes.items.filter((s) => s.role === 'rider' && s.status === 'Active');
          const scopedRiders =
            !isSuperAdminRole(staff.role) && staff.branchId
              ? allActiveRiders.filter(
                  (r) => r.branchId === staff.branchId || (!r.branchId && r.state === staff.state)
                )
              : allActiveRiders;
          setRidersList(scopedRiders);
        }
      }

      if (
        (activeSection === 'overview' || activeSection === 'verification_kyc') &&
        canStaffAccessSection(staff.role, activeSection)
      ) {
        const { data } = await supabase
          .from('shops')
          .select('*')
          .order('created', { ascending: false })
          .limit(200);
        if (Array.isArray(data)) setShopsList(data);
      }

      if (
        (activeSection === 'delivery_earnings' || activeSection === 'finance_escrow') &&
        canStaffAccessSection(staff.role, activeSection)
      ) {
        const earnRes = await fetchNaznetDeliveryEarnings();
        setDeliveryEarnings(earnRes.earnings);
        setTotalDeliveryEarnings(earnRes.totalDeliveryEarnings);
      }

      if (activeSection === 'finance_escrow' && canStaffAccessSection(staff.role, 'finance_escrow')) {
        const [walletsRes, txRes] = await Promise.all([
          supabase.from('shop_wallets').select('*').order('updated', { ascending: false }).limit(100),
          supabase.from('wallet_transactions').select('*').order('created', { ascending: false }).limit(100),
        ]);
        if (Array.isArray(walletsRes.data)) setShopWallets(walletsRes.data);
        if (Array.isArray(txRes.data)) setWalletTransactions(txRes.data);
      }

      if (activeSection === 'users_all' && canStaffAccessSection(staff.role, 'users_all')) {
        const { data } = await supabase
          .from('users')
          .select('id, full_name, name, phone, email, role, is_merchant, created')
          .order('created', { ascending: false })
          .limit(150);
        if (Array.isArray(data)) setUsersList(data);
      }

      if (
        activeSection === 'product_moderation' &&
        canStaffAccessSection(staff.role, 'product_moderation')
      ) {
        const { data } = await supabase
          .from('products')
          .select('*')
          .order('created', { ascending: false })
          .limit(150);
        if (Array.isArray(data)) setProductsList(data);
      }
    } finally {
      setLoadingData(false);
    }
  }, [staff, activeSection]);

  useEffect(() => {
    loadSectionData();
  }, [loadSectionData]);

  const roleDef = useMemo(() => (staff ? getStaffRoleDefinition(staff.role) : null), [staff]);

  const visibleTabs = useMemo(() => {
    if (!staff || !roleDef) return [];
    return ALL_STAFF_TABS.filter((t) => roleDef.allowedSections.includes(t.id));
  }, [staff, roleDef]);

  const handleLogout = () => {
    clearActiveStaffSession();
    setStaff(null);
    navigateTo('staff_login');
  };

  // Delivery Manager: Assign order to Rider & update tracking stage
  const handleAssignRider = async (orderId: string, riderId: string) => {
    if (!staff || !canStaffAccessSection(staff.role, 'delivery_orders')) return;
    const rider = ridersList.find((r) => r.id === riderId);
    if (!rider) return;
    const prev = riderAssignments[orderId];
    const next: RiderOrderAssignment = {
      orderId,
      riderId: rider.id,
      riderName: rider.name,
      riderCode: rider.staffCode,
      deliveryStage: prev?.deliveryStage || 'Pending',
      assignedAt: new Date().toISOString(),
    };
    saveRiderOrderAssignment(next);
    setRiderAssignments(getRiderOrderAssignments());
    try {
      await supabase
        .from('orders')
        .update({ assigned_rider_id: rider.id, assigned_rider_code: rider.staffCode })
        .eq('id', orderId);
    } catch {
      // optional column on orders
    }
    await recordStaffActionLog('Assigned Delivery Rider', `Order ${orderId} -> ${rider.name} (${rider.staffCode})`);
    showToast(`Assigned order to ${rider.name}`);
  };

  const handleUpdateDeliveryStage = async (
    orderId: string,
    stage: 'Pending' | 'On The Way' | 'Delivered'
  ) => {
    if (!staff || !canStaffAccessSection(staff.role, 'delivery_orders')) return;
    const prev = riderAssignments[orderId];
    const next: RiderOrderAssignment = {
      orderId,
      riderId: prev?.riderId || '',
      riderName: prev?.riderName || 'Unassigned',
      riderCode: prev?.riderCode || '',
      deliveryStage: stage,
      assignedAt: prev?.assignedAt || new Date().toISOString(),
      deliveredAt: stage === 'Delivered' ? new Date().toISOString() : undefined,
    };
    saveRiderOrderAssignment(next);
    setRiderAssignments(getRiderOrderAssignments());
    try {
      await supabase
        .from('orders')
        .update({ delivery_status: stage, status: stage === 'Delivered' ? 'Delivered' : 'Processing' })
        .eq('id', orderId);
    } catch {
      // non-fatal
    }
    await recordStaffActionLog('Updated Delivery Status', `Order ${orderId} -> ${stage}`);
    showToast(`Delivery status updated to ${stage}`);
    loadSectionData();
  };

  // Rider: Mark assigned order as Delivered using customer Escrow Code
  const handleRiderMarkDelivered = async (order: any) => {
    if (!staff || staff.role !== 'rider') return;
    const orderId = String(order.id);
    const enteredCode = String(escrowInputs[orderId] || '').trim();
    const expectedCode = String(order.escrow_code || order.secret_key || order.escrowCode || '').trim();

    if (!enteredCode) {
      setRiderActionMsg((p) => ({
        ...p,
        [orderId]: { ok: false, text: 'Enter the customer 6-digit Escrow Code first.' },
      }));
      return;
    }

    if (expectedCode && enteredCode !== expectedCode) {
      setRiderActionMsg((p) => ({
        ...p,
        [orderId]: { ok: false, text: 'Incorrect Escrow Code. Please verify with the customer.' },
      }));
      return;
    }

    const prev = riderAssignments[orderId];
    saveRiderOrderAssignment({
      orderId,
      riderId: staff.id,
      riderName: staff.name,
      riderCode: staff.staffCode,
      deliveryStage: 'Delivered',
      assignedAt: prev?.assignedAt || new Date().toISOString(),
      deliveredAt: new Date().toISOString(),
    });
    setRiderAssignments(getRiderOrderAssignments());

    try {
      await supabase
        .from('orders')
        .update({ status: 'Delivered', delivery_status: 'Delivered' })
        .eq('id', orderId);
    } catch {
      // non-fatal
    }

    // Attempt atomic escrow release + automatic staff commission settlement if not yet released
    const shopId = String(order.shop_id || order.shopId || order.shop || '').trim();
    const escrowSt = String(order.escrow_status || order.escrowStatus || '').toLowerCase();
    if (shopId && escrowSt !== 'released' && escrowSt !== 'refunded') {
      try {
        await claimEscrowOrderAtomic({
          orderId,
          secretKeyInput: enteredCode,
          shopId,
          ownerId: order.seller_id || order.owner_id || null,
          enteredBy: staff.staffCode,
        });
      } catch {
        // non-fatal if order already settled or handled by seller
      }
    }

    await recordStaffActionLog('Rider Marked Delivered', `Order ${orderId} verified with Escrow Code`);
    setRiderActionMsg((p) => ({
      ...p,
      [orderId]: { ok: true, text: 'Order marked as Delivered! Escrow Code verified.' },
    }));
    showToast('Delivery confirmed with Escrow Code!');
    loadSectionData();
  };

  // Finance Officer: Execute real Escrow Release or Escrow Refund (idempotent atomic)
  const handleFinanceEscrowExecute = async () => {
    if (!staff || !financeEscrowConfirm || !canStaffAccessSection(staff.role, 'finance_escrow')) return;
    const { order, action } = financeEscrowConfirm;
    const orderId = String(order.id);
    setFinanceBusyId(orderId);
    try {
      if (action === 'release') {
        const res = await claimEscrowOrderAtomic({
          orderId,
          secretKeyInput: '',
          shopId: String(order.shop_id || order.shopId || order.shop || ''),
          ownerId: order.seller_id || order.owner_id || null,
          enteredBy: `${staff.name} (${staff.staffCode})`,
          bypassSecretCheck: true,
        });
        if (res.success) {
          await recordStaffActionLog(
            'Finance Released Escrow',
            `Order #${orderId.slice(0, 10)} released to ${order.shop_name || 'Merchant'}`
          );
          showToast(res.message || 'Escrow released to seller!');
        } else {
          showToast(res.message || 'Could not release escrow');
        }
      } else {
        const res = await refundEscrow({
          orderId,
          cancelledBy: 'admin',
          reason: `Refunded by Finance Officer (${staff.staffCode})`,
        });
        if (res.success) {
          await recordStaffActionLog(
            'Finance Refunded Escrow',
            `Order #${orderId.slice(0, 10)} refunded ₦${Number(res.refundedAmount || 0).toLocaleString('en-NG')}`
          );
          showToast(res.message || 'Escrow refunded to buyer!');
        } else {
          showToast(res.message || 'Could not refund escrow');
        }
      }
      setFinanceEscrowConfirm(null);
      await loadSectionData();
    } finally {
      setFinanceBusyId(null);
    }
  };

  // Inventory Manager: Add Stock to product
  const handleInventoryAddStock = async (prod: any) => {
    if (!staff || !canStaffAccessSection(staff.role, 'product_moderation')) return;
    const prodId = String(prod.id);
    const delta = Math.floor(Number(stockDeltaMap[prodId] || 0));
    if (!Number.isFinite(delta) || delta <= 0) {
      showToast('Enter a valid positive quantity to add');
      return;
    }
    const currentStock = Number(prod.stock ?? prod.quantity ?? 0);
    const nextStock = currentStock + delta;
    setSavingProductId(prodId);
    try {
      await supabase
        .from('products')
        .update({ stock: nextStock, in_stock: nextStock > 0 })
        .eq('id', prodId);
      setStockDeltaMap((prev) => ({ ...prev, [prodId]: '' }));
      await recordStaffActionLog('Inventory Added Stock', `${prod.name || prodId}: ${currentStock} -> ${nextStock}`);
      showToast(`Stock updated to ${nextStock}`);
      await loadSectionData();
    } finally {
      setSavingProductId(null);
    }
  };

  // Inventory Manager: Edit Product Price
  const handleInventoryUpdatePrice = async (prod: any) => {
    if (!staff || !canStaffAccessSection(staff.role, 'product_moderation')) return;
    const prodId = String(prod.id);
    const newPrice = Number(priceEditMap[prodId]);
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      showToast('Enter a valid price greater than ₦0');
      return;
    }
    setSavingProductId(prodId);
    try {
      await supabase.from('products').update({ price: newPrice }).eq('id', prodId);
      setPriceEditMap((prev) => ({ ...prev, [prodId]: '' }));
      await recordStaffActionLog(
        'Inventory Updated Price',
        `${prod.name || prodId}: ₦${Number(prod.price || 0).toLocaleString('en-NG')} -> ₦${newPrice.toLocaleString('en-NG')}`
      );
      showToast(`Price updated to ₦${newPrice.toLocaleString('en-NG')}`);
      await loadSectionData();
    } finally {
      setSavingProductId(null);
    }
  };

  // Verification Officer: Approve or Reject Vendor CAC / NIN
  const handleVerificationDecision = async (
    shop: any,
    decision: 'approved' | 'rejected',
    reason?: string
  ) => {
    if (!staff || !canStaffAccessSection(staff.role, 'verification_kyc')) return;
    const shopId = String(shop.id);
    if (decision === 'rejected' && !String(reason || '').trim()) {
      showToast('Please enter a rejection reason');
      return;
    }
    setKycBusyId(shopId);
    try {
      const patch =
        decision === 'approved'
          ? {
              cac_verified: true,
              verified: true,
              status: 'approved',
              verification_status: 'approved',
              rejection_reason: '',
            }
          : {
              cac_verified: false,
              verified: false,
              status: 'rejected',
              verification_status: 'rejected',
              rejection_reason: String(reason || '').trim(),
            };
      await supabase.from('shops').update(patch).eq('id', shopId);
      await recordStaffActionLog(
        decision === 'approved' ? 'Verification Approved Vendor KYC' : 'Verification Rejected Vendor KYC',
        `${shop.name || shop.shop_name || shopId}${reason ? ` — ${reason}` : ''}`
      );
      showToast(
        decision === 'approved'
          ? `Approved ${shop.name || shop.shop_name || 'Vendor'} KYC!`
          : `Rejected ${shop.name || shop.shop_name || 'Vendor'} KYC.`
      );
      setRejectKycShop(null);
      setRejectKycReason('');
      setVerifyPreviewShop(null);
      await loadSectionData();
    } finally {
      setKycBusyId(null);
    }
  };

  // Finance Officer: Approve Claim Funds / Wallet Withdrawals & Escalated Refunds
  const handleApproveWalletTransaction = async (tx: any, nextStatus: 'approved' | 'rejected') => {
    if (!staff || !canStaffAccessSection(staff.role, 'finance_escrow')) return;
    try {
      await supabase
        .from('wallet_transactions')
        .update({ status: nextStatus })
        .eq('id', String(tx.id));
    } catch {
      // non-fatal
    }
    await recordStaffActionLog(
      nextStatus === 'approved' ? 'Finance Approved Payout' : 'Finance Rejected Payout',
      `Transaction ${tx.id} (₦${Number(tx.amount || 0).toLocaleString('en-NG')})`
    );
    showToast(`Payout ${nextStatus}`);
    loadSectionData();
  };

  const handleResolveEscalation = async (escId: string, decision: 'approved' | 'rejected') => {
    if (!staff || !canStaffAccessSection(staff.role, 'finance_escrow')) return;
    const updated = refundEscalations.map((e) =>
      e.id === escId
        ? {
            ...e,
            status: decision,
            resolvedBy: `${staff.name} (${staff.staffCode})`,
            resolvedAt: new Date().toISOString(),
          }
        : e
    );
    saveRefundEscalations(updated);
    setRefundEscalations(updated);
    await recordStaffActionLog('Finance Resolved Refund Escalation', `Refund ${escId} -> ${decision}`);
    showToast(`Escalated refund ${decision}`);
  };

  // Customer Support: Escalate Refund to Finance
  const handleSubmitRefundEscalation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff || !canStaffAccessSection(staff.role, 'support_chats')) return;
    if (!escOrderId.trim() || !escReason.trim()) {
      showToast('Enter Order ID and dispute reason');
      return;
    }
    const item: RefundEscalation = {
      id: `ESC-${Date.now()}`,
      orderId: escOrderId.trim(),
      customerName: escCustomerName.trim() || 'Customer',
      customerPhone: escCustomerPhone.trim(),
      amount: Math.max(0, Number(escAmount) || 0),
      reason: escReason.trim(),
      escalatedBy: staff.name,
      escalatedByCode: staff.staffCode,
      status: 'pending_finance',
      createdAt: new Date().toISOString(),
    };
    const next = [item, ...refundEscalations];
    saveRefundEscalations(next);
    setRefundEscalations(next);
    setEscOrderId('');
    setEscCustomerName('');
    setEscCustomerPhone('');
    setEscAmount('');
    setEscReason('');
    await recordStaffActionLog('Support Escalated Refund', `Order ${item.orderId} -> Finance`);
    showToast('Refund escalated to Finance Officer');
  };

  // Marketing: Create Banner / Promo / Notification
  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staff || !canStaffAccessSection(staff.role, 'marketing_hub')) return;
    if (!campTitle.trim() || !campMessage.trim()) {
      showToast('Enter title and message');
      return;
    }
    const item: MarketingCampaignItem = {
      id: `MKT-${Date.now()}`,
      type: campType,
      title: campTitle.trim(),
      message: campMessage.trim(),
      promoCode: campPromoCode.trim().toUpperCase() || undefined,
      discountText: campDiscount.trim() || undefined,
      active: true,
      createdBy: `${staff.name} (${staff.staffCode})`,
      createdAt: new Date().toISOString(),
    };
    const next = [item, ...campaigns];
    saveMarketingCampaigns(next);
    setCampaigns(next);
    setCampTitle('');
    setCampMessage('');
    setCampPromoCode('');
    setCampDiscount('');
    await recordStaffActionLog('Created Marketing Campaign', `${item.type.toUpperCase()}: ${item.title}`);
    showToast(`${campType.toUpperCase()} published!`);
  };

  // Product Moderator: Approve / Remove Products
  const handleModerateProduct = async (prod: any, action: 'approve' | 'remove') => {
    if (!staff || !canStaffAccessSection(staff.role, 'product_moderation')) return;
    const prodId = String(prod.id);
    try {
      if (action === 'approve') {
        await supabase.from('products').update({ status: 'active', is_approved: true }).eq('id', prodId);
      } else {
        await supabase.from('products').delete().eq('id', prodId);
      }
    } catch {
      // non-fatal
    }
    await recordStaffActionLog(
      action === 'approve' ? 'Approved Product' : 'Removed Product',
      `${prod.name || prod.title || prodId}`
    );
    showToast(action === 'approve' ? 'Product approved' : 'Product removed');
    loadSectionData();
  };

  if (!staff || !roleDef) {
    return (
      <div className="min-h-screen bg-[#070312] text-white flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-4">
          <Lock className="w-10 h-10 text-amber-400 mx-auto" />
          <h2 className="text-lg font-black">Staff Sign-In Required</h2>
          <p className="text-xs text-slate-400">
            Please sign in with your Staff Code or Phone Number to access your role dashboard.
          </p>
          <button
            type="button"
            onClick={() => navigateTo('staff_login')}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs cursor-pointer"
          >
            Go to Staff Login
          </button>
        </div>
      </div>
    );
  }

  const sectionAuthorized = canStaffAccessSection(staff.role, activeSection);

  // Branch scope for non-Super-Admin roles (Branch Manager, Delivery Manager, Rider)
  const staffBranchScope =
    !isSuperAdminRole(staff.role) && (staff.branchId || (staff.state && staff.state !== 'Nationwide'))
      ? {
          id: staff.branchId || '',
          branchName: staff.branchName || `${staff.state} Branch`,
          branchCode: staff.branchCode || '',
          state: staff.state || '',
        }
      : null;

  // Orders & Shops scoped to staff's Branch (Super Admin sees all branches)
  const branchScopedOrders = staffBranchScope
    ? orders.filter((o) => doesRecordMatchBranch(o, staffBranchScope))
    : orders;

  const branchScopedShops = staffBranchScope
    ? shopsList.filter((s) => doesRecordMatchBranch(s, staffBranchScope))
    : shopsList;

  const branchTotalSales = branchScopedOrders.reduce(
    (sum, o) => sum + Number(o.total_amount || o.amount || 0),
    0
  );

  const pendingEscrowOrders = orders.filter((o) => {
    const st = String(o.status || '').toLowerCase();
    const esc = String(o.escrow_status || o.escrowStatus || '').toLowerCase();
    return (
      st !== 'cancelled' &&
      st !== 'canceled' &&
      st !== 'completed' &&
      st !== 'refunded' &&
      esc !== 'released' &&
      esc !== 'refunded'
    );
  });

  const lowStockCount = productsList.filter((p) => Number(p.stock ?? p.quantity ?? 10) <= 5).length;
  const visibleProducts = lowStockOnly
    ? productsList.filter((p) => Number(p.stock ?? p.quantity ?? 10) <= 5)
    : productsList;

  const pendingKycShops = shopsList.filter((s) => {
    const st = String(s.verification_status || s.status || '').toLowerCase();
    return !s.cac_verified && st !== 'approved';
  });
  const visibleKycShops = kycFilter === 'pending' ? pendingKycShops : shopsList;

  // Naznet delivery orders filtered for Delivery Manager (scoped to their Branch state)
  const naznetDeliveryOrders = branchScopedOrders.filter((o) => {
    const opt = String(o.delivery_option || o.deliveryOption || '').toLowerCase();
    return !opt || opt.includes('naznet') || opt === 'delivery' || Number(o.delivery_fee || 0) > 0;
  });

  // Rider ONLY sees orders assigned specifically to them (within their branch)
  const riderOnlyOrders = orders.filter((o) => {
    const oid = String(o.id);
    const assign = riderAssignments[oid];
    const assignedId = String(o.assigned_rider_id || assign?.riderId || '');
    const assignedCode = String(o.assigned_rider_code || assign?.riderCode || '').toUpperCase();
    return (
      (assignedId && assignedId === staff.id) ||
      (assignedCode && assignedCode === staff.staffCode.toUpperCase())
    );
  });

  return (
    <div className="min-h-screen bg-[#070312] text-slate-100 flex flex-col font-sans">
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl bg-[#1a0b33] border border-purple-500/50 text-xs font-bold text-white shadow-2xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <NaznetLogo variant="white" size="sm" showTagline={false} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-black text-white truncate">{staff.name}</span>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${roleDef.badgeClasses}`}
                >
                  {roleDef.shortLabel}
                </span>
                {staff.branchName && (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-purple-950/90 text-purple-200 border border-purple-500/40 inline-flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-[#FF7A00]" />
                    <span>{staff.branchName}</span>
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-400 truncate">
                {staff.state || 'Nationwide'} •{' '}
                <span className="font-mono text-amber-300 font-bold">{staff.staffCode}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSuperAdminRole(staff.role) && (
              <button
                type="button"
                onClick={() => navigateTo('admin')}
                className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Full Admin Console</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-xl bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-800/70 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Shell */}
      <div className="max-w-7xl w-full mx-auto flex-1 px-4 py-5 space-y-5">
        {/* Persistent Staff Referral Earnings & Wallet Strip (visible on EVERY Staff Dashboard) */}
        <StaffWalletEarningsPanel
          staff={staff}
          compactHeaderOnly
          onOpenFullTab={() => setActiveSection('my_referrals')}
        />

        {/* Role Navigation Bar (ONLY shows sections permitted for this role) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`shrink-0 px-3.5 py-2.5 rounded-xl text-xs font-black inline-flex items-center gap-2 border transition cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white border-purple-400/50 shadow-lg shadow-purple-900/30'
                    : 'bg-slate-900/90 text-slate-300 border-slate-800 hover:border-purple-600/50 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.id === 'my_referrals' && (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px]">
                    {referredVendors.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ACCESS DENIED GUARD */}
        {!sectionAuthorized ? (
          <div className="bg-rose-950/40 border border-rose-700/60 rounded-3xl p-10 text-center space-y-3">
            <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
            <h2 className="text-xl font-black text-white">Access Denied</h2>
            <p className="text-xs text-rose-200 max-w-md mx-auto">
              Your role (<strong>{roleDef.shortLabel}</strong>) is not permitted to open this page.
            </p>
            <button
              type="button"
              onClick={() => setActiveSection(roleDef.defaultSection)}
              className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
            >
              Return to My Dashboard
            </button>
          </div>
        ) : (
          <>
            {/* OVERVIEW (Super Admin & Branch Manager) */}
            {activeSection === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-slate-400">
                      {staffBranchScope ? 'Branch Shops' : 'Total Shops'}
                    </p>
                    <p className="text-2xl font-black text-white mt-1 tabular-nums">
                      {branchScopedShops.length}
                    </p>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-purple-300">
                      {staffBranchScope ? 'Branch Orders' : 'Total Orders'}
                    </p>
                    <p className="text-2xl font-black text-white mt-1 tabular-nums">
                      {branchScopedOrders.length}
                    </p>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-cyan-300">
                      {staffBranchScope ? 'Branch Riders' : 'Active Riders'}
                    </p>
                    <p className="text-2xl font-black text-cyan-200 mt-1 tabular-nums">
                      {ridersList.length}
                    </p>
                  </div>
                  <div className="bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-emerald-300">
                      {staffBranchScope ? 'Branch Sales' : 'Total Sales'}
                    </p>
                    <p className="text-2xl font-black text-emerald-300 mt-1 tabular-nums">
                      ₦{branchTotalSales.toLocaleString('en-NG')}
                    </p>
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-3">
                  <h2 className="text-base font-black text-white">
                    {roleDef.shortLabel} Workspace
                  </h2>
                  <p className="text-xs text-slate-400">{roleDef.summary}</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                    <div className="p-4 rounded-2xl bg-emerald-950/30 border border-emerald-800/50 space-y-1.5">
                      <p className="text-[11px] font-black text-emerald-300 uppercase">Permitted Actions</p>
                      {roleDef.permissions.map((p, i) => (
                        <p key={i} className="text-xs text-emerald-100 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>{p}</span>
                        </p>
                      ))}
                    </div>
                    {roleDef.restrictions.length > 0 && (
                      <div className="p-4 rounded-2xl bg-rose-950/30 border border-rose-800/50 space-y-1.5">
                        <p className="text-[11px] font-black text-rose-300 uppercase">Restricted</p>
                        {roleDef.restrictions.map((r, i) => (
                          <p key={i} className="text-xs text-rose-100 flex items-center gap-1.5">
                            <Ban className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            <span>{r}</span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* BRANCH MANAGEMENT (Super Admin & Branch Manager) */}
            {activeSection === 'branch_management' && (
              <BranchManagementPanel
                callerRole={staff.role}
                callerStaffId={staff.id}
                callerBranchId={staff.branchId}
                onNotify={showToast}
              />
            )}

            {/* STAFF MANAGEMENT (Super Admin & Branch Manager) */}
            {activeSection === 'staff_management' && (
              <StaffManagementPanel
                callerRole={staff.role}
                callerStaffId={staff.id}
                onNotify={showToast}
              />
            )}

            {/* MARKET MANAGER / BRANCH MANAGER SHOP APPROVALS & OPEN/CLOSE */}
            {activeSection === 'vendors' && (
              <MerchantsManager
                onNotify={showToast}
                branchFilter={staff.role === 'branch_manager' ? staffBranchScope : null}
              />
            )}

            {/* VERIFICATION OFFICER: CAC / NIN PENDING REVIEW, APPROVE / REJECT WITH REASON */}
            {activeSection === 'verification_kyc' && (
              <div className="space-y-4">
                <div className="bg-slate-900/90 border border-indigo-500/30 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black text-white">CAC &amp; NIN Vendor Verification</h3>
                    <p className="text-xs text-slate-400">
                      Inspect uploaded CAC Certificates, RC Numbers, and Shop Owner IDs. Approve verified shops or reject with a clear reason.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setKycFilter('pending')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                        kycFilter === 'pending'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      Pending ({pendingKycShops.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setKycFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                        kycFilter === 'all'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      All ({shopsList.length})
                    </button>
                    <button
                      type="button"
                      onClick={loadSectionData}
                      className="p-2 rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {visibleKycShops.length === 0 ? (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-10 text-center space-y-2">
                    <ShieldCheck className="w-10 h-10 text-emerald-400 mx-auto" />
                    <p className="text-sm font-bold text-slate-200">All vendor verifications are up to date</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {visibleKycShops.map((shop) => {
                      const shopId = String(shop.id);
                      const isVerified = Boolean(shop.cac_verified || shop.verified);
                      const statusLabel = String(shop.verification_status || shop.status || 'pending');
                      const rcNumber = shop.cac_number || shop.rc_number || shop.nin || 'Not provided';
                      const cacImg = shop.cac_certificate_url || shop.cac_document || shop.cac_image || '';
                      const ownerImg = shop.owner_photo_url || shop.owner_photo || '';
                      return (
                        <div
                          key={shopId}
                          className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-black text-white">
                                {shop.name || shop.shop_name || 'Vendor Shop'}
                              </p>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                  isVerified
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : statusLabel.toLowerCase() === 'rejected'
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                {isVerified ? 'Verified' : statusLabel}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300">
                              Owner: <strong>{shop.owner_name || shop.ownerName || 'Merchant'}</strong> •{' '}
                              <span className="font-mono">{shop.phone || shop.owner_phone || 'No phone'}</span> •{' '}
                              {shop.market_name || shop.state || 'Nigeria'}
                            </p>
                            <p className="text-[11px] text-indigo-300 font-mono">
                              CAC / NIN Ref: {rcNumber}
                            </p>
                            {shop.rejection_reason && (
                              <p className="text-[11px] text-rose-300">
                                Rejection Reason: {shop.rejection_reason}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {(cacImg || ownerImg) && (
                              <button
                                type="button"
                                onClick={() => setVerifyPreviewShop(shop)}
                                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View Docs</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={kycBusyId === shopId}
                              onClick={() => handleVerificationDecision(shop, 'approved')}
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={kycBusyId === shopId}
                              onClick={() => {
                                setRejectKycShop(shop);
                                setRejectKycReason(shop.rejection_reason || '');
                              }}
                              className="px-3.5 py-1.5 rounded-xl bg-rose-900 hover:bg-rose-800 disabled:opacity-50 text-rose-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ALL ORDERS (Super Admin sees all; Branch Manager sees only their branch state) */}
            {activeSection === 'orders_all' && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-black text-white">
                      {staffBranchScope
                        ? `${staffBranchScope.branchName} Orders (${branchScopedOrders.length})`
                        : `All Marketplace Orders (${branchScopedOrders.length})`}
                    </h3>
                    {staffBranchScope && (
                      <p className="text-[11px] text-purple-300">
                        Branch-scoped view: showing orders for {staffBranchScope.state}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={loadSectionData}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-950 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                        <th className="p-3">Order ID</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Shop</th>
                        <th className="p-3">Amount</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {branchScopedOrders.map((o) => (
                        <tr key={o.id} className="hover:bg-slate-800/30">
                          <td className="p-3 font-mono text-purple-300">{String(o.id).slice(0, 12)}</td>
                          <td className="p-3 text-white font-bold">{o.buyer_name || o.customer_name || 'Buyer'}</td>
                          <td className="p-3 text-slate-300">{o.shop_name || o.merchant_name || '—'}</td>
                          <td className="p-3 font-black text-amber-300">
                            ₦{Number(o.total_amount || o.amount || 0).toLocaleString('en-NG')}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 text-[10px] font-bold">
                              {o.status || 'Pending'}
                            </span>
                          </td>
                          <td className="p-3 text-slate-400">
                            {o.created ? new Date(o.created).toLocaleDateString('en-NG') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ALL USERS (Super Admin & Admin Manager) */}
            {activeSection === 'users_all' && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-black text-white">Registered Users ({usersList.length})</h3>
                  <button
                    type="button"
                    onClick={loadSectionData}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-950 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                        <th className="p-3">Name</th>
                        <th className="p-3">Phone</th>
                        <th className="p-3">Email</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Joined</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {usersList.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-800/30">
                          <td className="p-3 font-bold text-white">{u.full_name || u.name || 'User'}</td>
                          <td className="p-3 font-mono text-slate-300">{u.phone || '—'}</td>
                          <td className="p-3 text-slate-400">{u.email || '—'}</td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-purple-200 text-[10px] font-bold">
                              {u.is_merchant ? 'Merchant' : u.role || 'Customer'}
                            </span>
                          </td>
                          <td className="p-3 text-slate-400">
                            {u.created ? new Date(u.created).toLocaleDateString('en-NG') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* DELIVERY MANAGER: NAZNET DELIVERY ORDERS + ASSIGN RIDER + TRACK STATUS */}
            {activeSection === 'delivery_orders' && (
              <div className="space-y-4">
                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black text-white">Naznet Delivery Dispatch</h3>
                    <p className="text-xs text-slate-400">
                      Assign Naznet Delivery orders to active Riders (NZN-RDR) and track Pending → On The Way → Delivered.
                    </p>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-black">
                    {ridersList.length} Active Riders
                  </span>
                </div>

                {naznetDeliveryOrders.length === 0 ? (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-10 text-center text-xs text-slate-400">
                    No Naznet Delivery orders found yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {naznetDeliveryOrders.map((o) => {
                      const oid = String(o.id);
                      const assign = riderAssignments[oid];
                      const currentStage =
                        assign?.deliveryStage ||
                        (String(o.delivery_status || o.status || '').toLowerCase().includes('deliver')
                          ? 'Delivered'
                          : String(o.delivery_status || '').toLowerCase().includes('way')
                          ? 'On The Way'
                          : 'Pending');
                      return (
                        <div
                          key={oid}
                          className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-xs font-black text-cyan-300">
                                #{oid.slice(0, 10)}
                              </span>
                              <span className="text-xs font-bold text-white">
                                {o.buyer_name || o.customer_name || 'Customer'}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">
                                {o.buyer_phone || o.customer_phone || ''}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              <span>{o.delivery_address || o.shipping_address || o.customer_state || 'Delivery address pending'}</span>
                            </p>
                            <p className="text-[11px] text-emerald-300 font-bold">
                              Delivery Fee: ₦{Number(o.delivery_fee || 0).toLocaleString('en-NG')}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={assign?.riderId || ''}
                              onChange={(e) => {
                                if (e.target.value) handleAssignRider(oid, e.target.value);
                              }}
                              className="px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-cyan-400"
                            >
                              <option value="">-- Assign Rider --</option>
                              {ridersList.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name} ({r.staffCode}) • {r.state}
                                </option>
                              ))}
                            </select>

                            <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-1 gap-1">
                              {(['Pending', 'On The Way', 'Delivered'] as const).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() => handleUpdateDeliveryStage(oid, st)}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black cursor-pointer transition ${
                                    currentStage === st
                                      ? st === 'Delivered'
                                        ? 'bg-emerald-600 text-white'
                                        : st === 'On The Way'
                                        ? 'bg-amber-600 text-white'
                                        : 'bg-purple-600 text-white'
                                      : 'text-slate-400 hover:text-white'
                                  }`}
                                >
                                  {st}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* DELIVERY EARNINGS (Read-only for Delivery Manager & Finance Officer) */}
            {activeSection === 'delivery_earnings' && (
              <div className="space-y-4">
                <div className="bg-slate-900/90 border border-emerald-500/30 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300">
                      Naznet Delivery Earnings (Read-Only)
                    </span>
                    <p className="text-3xl font-black text-white mt-1 tabular-nums">
                      ₦{totalDeliveryEarnings.toLocaleString('en-NG')}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Only Super Admin can change delivery charge prices or withdraw Naznet earnings.
                    </p>
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                  <div className="p-4 border-b border-slate-800">
                    <h3 className="text-xs font-black text-white uppercase">Recent Delivery Fee Credits ({deliveryEarnings.length})</h3>
                  </div>
                  {deliveryEarnings.length === 0 ? (
                    <p className="p-8 text-center text-xs text-slate-400">No Naznet Delivery earnings recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-800">
                      {deliveryEarnings.slice(0, 50).map((e) => (
                        <div key={e.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-bold text-white">{e.shopName || 'Shop Order'}</p>
                            <p className="text-[10px] text-slate-400">
                              Order {e.order} • {e.customerName || 'Customer'}
                            </p>
                          </div>
                          <span className="font-black text-emerald-400 tabular-nums">
                            +₦{Number(e.deliveryFee || 0).toLocaleString('en-NG')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUPER ADMIN ONLY: DELIVERY PRICES & NAZNET WITHDRAW */}
            {activeSection === 'delivery_prices' && (
              <DeliveryChargesSettings onNotify={showToast} canEditPrices={isSuperAdminRole(staff.role)} />
            )}
            {activeSection === 'naznet_withdraw' && (
              <ProfitWithdrawal currentRole={staff.role} showToast={showToast} />
            )}

            {/* FINANCE OFFICER: ESCROW RELEASE/REFUND, STAFF WITHDRAWALS, COMMISSION PAYOUTS & CHARGES REPORT */}
            {activeSection === 'finance_escrow' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-slate-900/90 border border-amber-500/30 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-amber-300">Pending Escrow Orders</p>
                    <p className="text-2xl font-black text-white mt-1 tabular-nums">
                      {pendingEscrowOrders.length}
                    </p>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-slate-400">Active Shop Wallets</p>
                    <p className="text-2xl font-black text-white mt-1 tabular-nums">{shopWallets.length}</p>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-emerald-400">Naznet Delivery Earnings</p>
                    <p className="text-2xl font-black text-emerald-300 mt-1 tabular-nums">
                      ₦{totalDeliveryEarnings.toLocaleString('en-NG')}
                    </p>
                  </div>
                  <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
                    <p className="text-[11px] font-bold text-amber-400">Pending Support Refunds</p>
                    <p className="text-2xl font-black text-amber-300 mt-1 tabular-nums">
                      {refundEscalations.filter((r) => r.status === 'pending_finance').length}
                    </p>
                  </div>
                </div>

                {/* Live Escrow Override Queue (Working Release & Refund) */}
                <div className="bg-slate-900/90 border border-emerald-500/30 rounded-3xl overflow-hidden">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <h3 className="text-sm font-black text-white">
                        Pending Escrow Orders — Release or Refund ({pendingEscrowOrders.length})
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Releasing pays the vendor, deducts Naznet Fee, and automatically settles Staff Referral Commission.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={loadSectionData}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                  {pendingEscrowOrders.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">No pending escrow orders right now.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="bg-slate-950 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                            <th className="p-3">Order</th>
                            <th className="p-3">Shop</th>
                            <th className="p-3">Buyer</th>
                            <th className="p-3">Amount</th>
                            <th className="p-3">Status</th>
                            <th className="p-3 text-right">Escrow Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {pendingEscrowOrders.slice(0, 40).map((o) => {
                            const oid = String(o.id);
                            return (
                              <tr key={oid} className="hover:bg-slate-800/30">
                                <td className="p-3 font-mono text-purple-300">#{oid.slice(0, 10)}</td>
                                <td className="p-3 font-bold text-white">{o.shop_name || o.merchant_name || 'Shop'}</td>
                                <td className="p-3 text-slate-300">{o.buyer_name || o.customer_name || 'Buyer'}</td>
                                <td className="p-3 font-black text-amber-300 tabular-nums">
                                  ₦{Number(o.total_amount || o.amount || 0).toLocaleString('en-NG')}
                                </td>
                                <td className="p-3">
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                                    {o.escrow_status || o.status || 'Pending'}
                                  </span>
                                </td>
                                <td className="p-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={financeBusyId === oid}
                                      onClick={() => setFinanceEscrowConfirm({ order: o, action: 'release' })}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-black cursor-pointer"
                                    >
                                      Release
                                    </button>
                                    <button
                                      type="button"
                                      disabled={financeBusyId === oid}
                                      onClick={() => setFinanceEscrowConfirm({ order: o, action: 'refund' })}
                                      className="px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-600 disabled:opacity-50 text-white text-[11px] font-black cursor-pointer"
                                    >
                                      Refund
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Staff Commission Payouts & Staff Withdrawal Approvals */}
                <StaffCommissionPayoutsReport canApproveWithdrawals={true} />

                {/* Escalated Refunds from Customer Support */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                  <div className="p-4 border-b border-slate-800">
                    <h3 className="text-sm font-black text-white">Refunds Escalated by Customer Support</h3>
                  </div>
                  {refundEscalations.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">No refund escalations pending.</p>
                  ) : (
                    <div className="divide-y divide-slate-800">
                      {refundEscalations.map((esc) => (
                        <div key={esc.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-black text-white">
                              Order #{esc.orderId} • ₦{esc.amount.toLocaleString('en-NG')}
                            </p>
                            <p className="text-[11px] text-slate-300">
                              {esc.customerName} ({esc.customerPhone || 'No phone'}) — {esc.reason}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              Escalated by {esc.escalatedBy} ({esc.escalatedByCode})
                            </p>
                          </div>
                          {esc.status === 'pending_finance' ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleResolveEscalation(esc.id, 'approved')}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                              >
                                Approve Refund
                              </button>
                              <button
                                type="button"
                                onClick={() => handleResolveEscalation(esc.id, 'rejected')}
                                className="px-3 py-1.5 rounded-xl bg-rose-900 hover:bg-rose-800 text-rose-100 text-xs font-bold cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${
                                esc.status === 'approved'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {esc.status}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Shop Wallet Transactions (Approve Claim Funds / Withdrawals) */}
                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                  <div className="p-4 border-b border-slate-800">
                    <h3 className="text-sm font-black text-white">Shop Wallet Claims &amp; Withdrawals ({walletTransactions.length})</h3>
                  </div>
                  {walletTransactions.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">No wallet transactions recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-800">
                      {walletTransactions.slice(0, 50).map((tx) => {
                        const st = String(tx.status || 'completed').toLowerCase();
                        return (
                          <div key={tx.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                            <div>
                              <p className="font-bold text-white">
                                {String(tx.type || 'credit').toUpperCase()} — ₦{Number(tx.amount || 0).toLocaleString('en-NG')}
                              </p>
                              <p className="text-[10px] text-slate-400">
                                Shop: {tx.shop || '—'} • Order: {tx.order || '—'}
                              </p>
                            </div>
                            {st === 'pending' ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleApproveWalletTransaction(tx, 'approved')}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApproveWalletTransaction(tx, 'rejected')}
                                  className="px-3 py-1.5 rounded-xl bg-rose-900 text-rose-100 text-[11px] font-bold cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full bg-slate-800 text-emerald-300 text-[10px] font-black uppercase">
                                {st}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Naznet Transaction Charges & Fee Tiers Report */}
                <TransactionChargesSettings
                  canEditPrices={isSuperAdminRole(staff.role)}
                  onNotify={showToast}
                />
              </div>
            )}

            {/* CUSTOMER SUPPORT: CHATS + DISPUTES + ESCALATE REFUND TO FINANCE */}
            {activeSection === 'support_chats' && (
              <div className="space-y-5">
                <SupportChats
                  currentStaff={{
                    id: staff.id,
                    name: staff.name,
                    email: `${staff.phone}@naznet.ng`,
                    phone: staff.phone,
                    role: 'support',
                    status: staff.status,
                  }}
                  onShowToast={showToast}
                />

                <div className="bg-slate-900/90 border border-sky-500/30 rounded-3xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-5 h-5 text-sky-400" />
                    <div>
                      <h3 className="text-sm font-black text-white">Escalate Refund Dispute to Finance</h3>
                      <p className="text-xs text-slate-400">
                        Submit verified refund cases directly to the Finance Officer queue.
                      </p>
                    </div>
                  </div>
                  <form onSubmit={handleSubmitRefundEscalation} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={escOrderId}
                      onChange={(e) => setEscOrderId(e.target.value)}
                      placeholder="Order ID *"
                      className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      required
                      value={escAmount}
                      onChange={(e) => setEscAmount(e.target.value)}
                      placeholder="Refund Amount (₦) *"
                      className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <input
                      type="text"
                      value={escCustomerName}
                      onChange={(e) => setEscCustomerName(e.target.value)}
                      placeholder="Customer Name"
                      className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <input
                      type="tel"
                      value={escCustomerPhone}
                      onChange={(e) => setEscCustomerPhone(e.target.value)}
                      placeholder="Customer Phone"
                      className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <textarea
                      required
                      rows={2}
                      value={escReason}
                      onChange={(e) => setEscReason(e.target.value)}
                      placeholder="Describe dispute & refund reason *"
                      className="sm:col-span-2 px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="sm:col-span-2 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>Escalate Refund to Finance Officer</span>
                    </button>
                  </form>
                </div>
              </div>
            )}

            {/* RIDER: ONLY ASSIGNED ORDERS, CUSTOMER NAME/ADDRESS/PHONE, MARK DELIVERED WITH ESCROW CODE */}
            {activeSection === 'rider_deliveries' && (
              <div className="space-y-4">
                <div className="bg-slate-900/90 border border-amber-500/30 rounded-3xl p-5 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black text-white">My Assigned Deliveries</h3>
                    <p className="text-xs text-slate-400">
                      Only orders assigned to you ({staff.staffCode}) appear here. Ask the customer for their Escrow Code to confirm delivery.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={loadSectionData}
                    className="px-3 py-2 rounded-xl bg-slate-800 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {riderOnlyOrders.length === 0 ? (
                  <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-10 text-center space-y-2">
                    <Bike className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-bold text-slate-300">No deliveries assigned to you yet</p>
                    <p className="text-xs text-slate-500">
                      When the Delivery Manager assigns an order to you, customer name, phone, and address will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {riderOnlyOrders.map((o) => {
                      const oid = String(o.id);
                      const assign = riderAssignments[oid];
                      const isDelivered =
                        assign?.deliveryStage === 'Delivered' ||
                        String(o.status || '').toLowerCase() === 'delivered';
                      const msg = riderActionMsg[oid];
                      return (
                        <div
                          key={oid}
                          className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1">
                              <p className="text-xs font-black text-white">
                                Customer: {o.buyer_name || o.customer_name || 'Buyer'}
                              </p>
                              <p className="text-xs text-amber-300 font-mono flex items-center gap-1.5">
                                <Phone className="w-3.5 h-3.5" />
                                <span>{o.buyer_phone || o.customer_phone || 'Not provided'}</span>
                              </p>
                              <p className="text-xs text-slate-300 flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                                <span>{o.delivery_address || o.shipping_address || o.customer_state || 'Confirm with buyer'}</span>
                              </p>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                                isDelivered
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {isDelivered ? 'Delivered' : assign?.deliveryStage || 'Assigned'}
                            </span>
                          </div>

                          {!isDelivered && (
                            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-800">
                              <div className="relative flex-1">
                                <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                  type="text"
                                  value={escrowInputs[oid] || ''}
                                  onChange={(e) =>
                                    setEscrowInputs((prev) => ({ ...prev, [oid]: e.target.value }))
                                  }
                                  placeholder="Enter Customer Escrow Code"
                                  className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRiderMarkDelivered(o)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>Mark as Delivered</span>
                              </button>
                            </div>
                          )}

                          {msg && (
                            <p className={`text-[11px] font-bold ${msg.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {msg.text}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* MARKETING: BANNERS, PROMOS, NOTIFICATIONS */}
            {activeSection === 'marketing_hub' && (
              <div className="space-y-5">
                <div className="bg-slate-900/90 border border-pink-500/30 rounded-3xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-5 h-5 text-pink-400" />
                    <div>
                      <h3 className="text-sm font-black text-white">Create Banner, Promo or Notification</h3>
                      <p className="text-xs text-slate-400">Publish marketing campaigns across Naznet Market.</p>
                    </div>
                  </div>
                  <form onSubmit={handleCreateCampaign} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={campType}
                      onChange={(e) => setCampType(e.target.value as any)}
                      className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                    >
                      <option value="banner">Homepage Banner</option>
                      <option value="promo">Promo Campaign</option>
                      <option value="notification">Broadcast Notification</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={campTitle}
                      onChange={(e) => setCampTitle(e.target.value)}
                      placeholder="Campaign Title *"
                      className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    {campType === 'promo' && (
                      <>
                        <input
                          type="text"
                          value={campPromoCode}
                          onChange={(e) => setCampPromoCode(e.target.value)}
                          placeholder="Promo Code (e.g. NAZNET10)"
                          className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
                        />
                        <input
                          type="text"
                          value={campDiscount}
                          onChange={(e) => setCampDiscount(e.target.value)}
                          placeholder="Discount Text (e.g. 10% OFF)"
                          className="px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                        />
                      </>
                    )}
                    <textarea
                      required
                      rows={2}
                      value={campMessage}
                      onChange={(e) => setCampMessage(e.target.value)}
                      placeholder="Banner / Promo / Notification message *"
                      className="sm:col-span-2 px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="sm:col-span-2 py-2.5 rounded-xl bg-gradient-to-r from-pink-600 to-[#AF2EBF] text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Publish Campaign</span>
                    </button>
                  </form>
                </div>

                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                  <div className="p-4 border-b border-slate-800">
                    <h3 className="text-sm font-black text-white">Active Campaigns ({campaigns.length})</h3>
                  </div>
                  {campaigns.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">No marketing campaigns created yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-800">
                      {campaigns.map((c) => (
                        <div key={c.id} className="p-4 flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-pink-500/20 text-pink-300 text-[10px] font-black uppercase">
                                {c.type}
                              </span>
                              <p className="text-xs font-black text-white">{c.title}</p>
                              {c.promoCode && (
                                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                                  {c.promoCode}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-300 mt-1">{c.message}</p>
                            <p className="text-[10px] text-slate-500 mt-1">
                              By {c.createdBy} • {new Date(c.createdAt).toLocaleString('en-NG')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const next = campaigns.filter((x) => x.id !== c.id);
                              saveMarketingCampaigns(next);
                              setCampaigns(next);
                            }}
                            className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* INVENTORY MANAGER: ALL PRODUCTS, LOW STOCK ALERTS, ADD STOCK, EDIT PRICE, MODERATION */}
            {activeSection === 'product_moderation' && (
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-black text-white">
                      Inventory &amp; Product Control ({visibleProducts.length} of {productsList.length})
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Track low stock items, add inventory stock, edit product prices, or moderate listings.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setLowStockOnly((v) => !v)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer ${
                        lowStockOnly
                          ? 'bg-rose-600 text-white'
                          : 'bg-slate-800 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5" />
                      <span>Low Stock (≤5): {lowStockCount}</span>
                    </button>
                    <button
                      type="button"
                      onClick={loadSectionData}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>
                {loadingData ? (
                  <div className="p-10 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading products...</span>
                  </div>
                ) : visibleProducts.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-400">
                    {lowStockOnly ? 'No low stock products right now!' : 'No products found.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800">
                    {visibleProducts.map((p) => {
                      const pid = String(p.id);
                      const stockQty = Number(p.stock ?? p.quantity ?? 0);
                      const isLow = stockQty <= 5;
                      const isBusy = savingProductId === pid;
                      return (
                        <div key={pid} className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            {p.image_url ? (
                              <img
                                src={p.image_url}
                                alt={p.name || 'Product'}
                                className="w-11 h-11 rounded-xl object-cover border border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-slate-800 flex items-center justify-center text-slate-500 shrink-0">
                                <PackageCheck className="w-5 h-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-xs font-bold text-white truncate">{p.name || p.title || 'Product'}</p>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                    isLow
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : 'bg-emerald-500/20 text-emerald-300'
                                  }`}
                                >
                                  Stock: {stockQty}
                                </span>
                                <span className="text-[11px] font-black text-amber-300 tabular-nums">
                                  ₦{Number(p.price || 0).toLocaleString('en-NG')}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-400 truncate">
                                {normalizeMarketCategory(p.category, p.name || p.title)} • {p.productType || p.product_type || 'Piece'} • Status:{' '}
                                <span className="text-purple-300 font-bold">{p.status || 'active'}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {/* Add Stock */}
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                value={stockDeltaMap[pid] || ''}
                                onChange={(e) =>
                                  setStockDeltaMap((prev) => ({ ...prev, [pid]: e.target.value }))
                                }
                                placeholder="+Qty"
                                className="w-16 px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-[11px] text-white font-mono"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleInventoryAddStock(p)}
                                className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Stock</span>
                              </button>
                            </div>

                            {/* Edit Price */}
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                value={priceEditMap[pid] || ''}
                                onChange={(e) =>
                                  setPriceEditMap((prev) => ({ ...prev, [pid]: e.target.value }))
                                }
                                placeholder="New ₦"
                                className="w-24 px-2 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-[11px] text-white font-mono"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleInventoryUpdatePrice(p)}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Price</span>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleModerateProduct(p, 'approve')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleModerateProduct(p, 'remove')}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-900 hover:bg-rose-800 text-rose-100 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* STAFF REFERRAL EARNINGS, VENDORS INVITED, WALLET & WITHDRAWAL */}
            {activeSection === 'my_referrals' && <StaffWalletEarningsPanel staff={staff} />}
          </>
        )}
      </div>

      {/* FINANCE ESCROW RELEASE / REFUND CONFIRM MODAL */}
      {financeEscrowConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">
                {financeEscrowConfirm.action === 'release'
                  ? 'Confirm Escrow Release'
                  : 'Confirm Escrow Refund'}
              </h3>
              <button
                type="button"
                onClick={() => setFinanceEscrowConfirm(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {financeEscrowConfirm.action === 'release'
                ? `Release ₦${Number(
                    financeEscrowConfirm.order.total_amount || financeEscrowConfirm.order.amount || 0
                  ).toLocaleString('en-NG')} for Order #${String(financeEscrowConfirm.order.id).slice(
                    0,
                    10
                  )} to ${
                    financeEscrowConfirm.order.shop_name || 'Vendor'
                  }? This will credit the Seller, deduct Naznet Fee, and automatically credit any Staff Referral Commission.`
                : `Refund ₦${Number(
                    financeEscrowConfirm.order.total_amount || financeEscrowConfirm.order.amount || 0
                  ).toLocaleString('en-NG')} for Order #${String(financeEscrowConfirm.order.id).slice(
                    0,
                    10
                  )} back to the Buyer? This action is atomic and cannot be duplicated.`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={Boolean(financeBusyId)}
                onClick={() => setFinanceEscrowConfirm(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(financeBusyId)}
                onClick={handleFinanceEscrowExecute}
                className={`px-4 py-2 rounded-xl text-white text-xs font-black cursor-pointer inline-flex items-center gap-1.5 ${
                  financeEscrowConfirm.action === 'release'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {financeBusyId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {financeEscrowConfirm.action === 'release' ? 'Yes, Release Escrow' : 'Yes, Refund Buyer'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VERIFICATION OFFICER: DOCUMENT PREVIEW MODAL */}
      {verifyPreviewShop && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">
                KYC Documents — {verifyPreviewShop.name || verifyPreviewShop.shop_name}
              </h3>
              <button
                type="button"
                onClick={() => setVerifyPreviewShop(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              {(verifyPreviewShop.cac_certificate_url || verifyPreviewShop.cac_document || verifyPreviewShop.cac_image) && (
                <div>
                  <p className="text-[11px] font-bold text-indigo-300 mb-1">CAC Certificate</p>
                  <img
                    src={
                      verifyPreviewShop.cac_certificate_url ||
                      verifyPreviewShop.cac_document ||
                      verifyPreviewShop.cac_image
                    }
                    alt="CAC Certificate"
                    className="w-full max-h-64 object-contain rounded-xl border border-slate-700 bg-slate-950"
                  />
                </div>
              )}
              {(verifyPreviewShop.owner_photo_url || verifyPreviewShop.owner_photo) && (
                <div>
                  <p className="text-[11px] font-bold text-indigo-300 mb-1">Shop Owner Photo</p>
                  <img
                    src={verifyPreviewShop.owner_photo_url || verifyPreviewShop.owner_photo}
                    alt="Shop Owner"
                    className="w-full max-h-52 object-contain rounded-xl border border-slate-700 bg-slate-950"
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => handleVerificationDecision(verifyPreviewShop, 'approved')}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
              >
                Approve Vendor
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = verifyPreviewShop;
                  setVerifyPreviewShop(null);
                  setRejectKycShop(target);
                  setRejectKycReason(target.rejection_reason || '');
                }}
                className="px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-black cursor-pointer"
              >
                Reject with Reason
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VERIFICATION OFFICER: REJECT WITH REASON MODAL */}
      {rejectKycShop && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-rose-700/60 rounded-3xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">
                Reject Verification — {rejectKycShop.name || rejectKycShop.shop_name}
              </h3>
              <button
                type="button"
                onClick={() => setRejectKycShop(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={rejectKycReason}
              onChange={(e) => setRejectKycReason(e.target.value)}
              placeholder="Enter clear reason (e.g., Blurry CAC certificate, mismatched NIN name)..."
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectKycShop(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(kycBusyId)}
                onClick={() => handleVerificationDecision(rejectKycShop, 'rejected', rejectKycReason)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
