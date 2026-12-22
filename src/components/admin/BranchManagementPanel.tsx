import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  RefreshCw,
  MapPin,
  Phone,
  Users,
  Store,
  ShoppingBag,
  Wallet,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Search,
  ShieldAlert,
  ShieldCheck,
  Loader2,
  X,
  Copy,
  Check,
  KeyRound,
  Lock,
  Sparkles,
  UserCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  BranchStatus,
  NaznetBranch,
  createBranchOnServer,
  doesRecordMatchBranch,
  fetchBranchesFromServer,
  getVendorBranchSupplements,
  previewNextBranchCode,
  seedDefaultBranchesOnServer,
  transferStaffBranchOnServer,
  updateBranchOnServer,
} from '../../lib/branchManagement';
import {
  NAZNET_STAFF_ROLES,
  StaffProfile,
  bootstrapSuperAdminAccount,
  canManageTargetStaff,
  checkStaffBootstrapStatus,
  fetchStaffListFromServer,
  getStaffRoleDefinition,
  loginStaffWithCredentials,
  normalizeStaffRole,
} from '../../lib/staffManagement';
import { NIGERIA_STATES_ALL } from '../../data/nigeriaDirectoryCatalog';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import { fetchNaznetDeliveryEarnings, NaznetDeliveryEarning } from '../../lib/deliverySettings';

interface BranchManagementPanelProps {
  callerRole: string;
  callerStaffId?: string;
  callerBranchId?: string;
  onNotify?: (msg: string) => void;
}

export const BranchManagementPanel: React.FC<BranchManagementPanelProps> = ({
  callerRole,
  callerStaffId,
  callerBranchId,
  onNotify,
}) => {
  const normalizedRole = normalizeStaffRole(callerRole);
  const isSuperAdmin = normalizedRole === 'super_admin';
  const canViewPanel = normalizedRole === 'super_admin' || normalizedRole === 'branch_manager';

  const [branches, setBranches] = useState<NaznetBranch[]>([]);
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [shopsList, setShopsList] = useState<any[]>([]);
  const [ordersList, setOrdersList] = useState<any[]>([]);
  const [deliveryEarnings, setDeliveryEarnings] = useState<NaznetDeliveryEarning[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);

  // Auth gate if bearer missing
  const [needsServerAuth, setNeedsServerAuth] = useState(false);
  const [hasSuperAdminOnServer, setHasSuperAdminOnServer] = useState(true);
  const [unlockIdentifier, setUnlockIdentifier] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  // View state: List vs Branch Detail
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create Branch Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchState, setBranchState] = useState('Kaduna');
  const [branchCity, setBranchCity] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [branchStatus, setBranchStatus] = useState<BranchStatus>('Active');
  const [managerMode, setManagerMode] = useState<'none' | 'existing' | 'create'>('none');
  const [selectedManagerId, setSelectedManagerId] = useState('');
  const [newMgrName, setNewMgrName] = useState('');
  const [newMgrPhone, setNewMgrPhone] = useState('');
  const [newMgrPassword, setNewMgrPassword] = useState('');
  const [showMgrPass, setShowMgrPass] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Created Branch Confirmation Modal
  const [createdBranchSummary, setCreatedBranchSummary] = useState<{
    branch: NaznetBranch;
    managerStaff?: StaffProfile | null;
  } | null>(null);

  // Transfer Staff Modal
  const [transferTargetStaff, setTransferTargetStaff] = useState<StaffProfile | null>(null);
  const [transferDestBranchId, setTransferDestBranchId] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  // Assign Manager Modal (for an existing branch in Detail View)
  const [assignManagerBranch, setAssignManagerBranch] = useState<NaznetBranch | null>(null);
  const [assignManagerStaffId, setAssignManagerStaffId] = useState('');
  const [isUpdatingBranch, setIsUpdatingBranch] = useState(false);

  const loadAllData = useCallback(async () => {
    setIsLoading(true);
    const [branchesRes, staffRes] = await Promise.all([
      fetchBranchesFromServer(),
      fetchStaffListFromServer(),
    ]);

    if (branchesRes.requiresAuth || staffRes.requiresAuth) {
      setNeedsServerAuth(true);
      const boot = await checkStaffBootstrapStatus();
      setHasSuperAdminOnServer(boot.hasSuperAdmin);
      setIsLoading(false);
      return;
    }

    setNeedsServerAuth(false);
    if (branchesRes.success) {
      const visible =
        !isSuperAdmin && callerBranchId
          ? branchesRes.items.filter((b) => b.id === callerBranchId || b.managerId === callerStaffId)
          : branchesRes.items;
      setBranches(visible);
    }
    if (staffRes.success) {
      setStaffList(staffRes.items);
    }

    // Load Orders, Shops/Vendors, and Delivery Earnings for Branch Mini-Dashboards
    try {
      const [shopsRes, ordersRes, earnRes] = await Promise.all([
        supabase.from('shops').select('*').order('created', { ascending: false }).limit(250),
        supabase.from('orders').select('*').order('created', { ascending: false }).limit(250),
        fetchNaznetDeliveryEarnings(),
      ]);

      // Merge local vendor-branch supplements onto shop list so newly registered vendors show immediately
      const supMap = new Map(getVendorBranchSupplements().map((s) => [s.shopId, s]));
      const mergedShops = Array.isArray(shopsRes.data)
        ? shopsRes.data.map((sh: any) => {
            const sup = supMap.get(String(sh.id));
            return sup
              ? {
                  ...sh,
                  vendorBranch: sh.vendorBranch || sup.vendorBranch,
                  vendorBranchId: sh.vendorBranchId || sup.vendorBranchId,
                  vendorBranchName: sh.vendorBranchName || sup.vendorBranchName,
                }
              : sh;
          })
        : [];
      setShopsList(mergedShops);
      setOrdersList(Array.isArray(ordersRes.data) ? ordersRes.data : []);
      setDeliveryEarnings(earnRes.earnings || []);
    } catch {
      // non-fatal
    }

    setIsLoading(false);
  }, [isSuperAdmin, callerBranchId, callerStaffId]);

  useEffect(() => {
    if (canViewPanel) loadAllData();
  }, [canViewPanel, loadAllData]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      onNotify?.(`Copied: ${code}`);
      setTimeout(() => setCopiedCode((p) => (p === code ? null : p)), 2000);
    } catch {
      onNotify?.(code);
    }
  };

  // Compute live metrics per branch
  const getBranchMetrics = useCallback(
    (branch: NaznetBranch) => {
      const branchStaff = staffList.filter(
        (s) =>
          s.branchId === branch.id ||
          (!s.branchId &&
            s.branchName &&
            s.branchName.toLowerCase() === branch.branchName.toLowerCase())
      );

      const branchVendors = shopsList.filter((sh) => doesRecordMatchBranch(sh, branch));
      const branchShopIds = new Set(branchVendors.map((sh) => String(sh.id)));
      const branchOrders = ordersList.filter(
        (o) =>
          doesRecordMatchBranch(o, branch) ||
          (o.shop_id && branchShopIds.has(String(o.shop_id))) ||
          (o.vendor_id && branchShopIds.has(String(o.vendor_id)))
      );

      const branchOrderIds = new Set(branchOrders.map((o) => String(o.id)));
      const matchedEarnIds = new Set<string>();
      let branchDeliveryTotal = 0;

      for (const e of deliveryEarnings) {
        if (branchOrderIds.has(String(e.order)) || (e.shop && branchShopIds.has(String(e.shop)))) {
          branchDeliveryTotal += Number(e.deliveryFee || 0);
          matchedEarnIds.add(String(e.order));
        }
      }
      // Also sum delivery_fee from matched branch orders that weren't in deliveryEarnings yet
      for (const o of branchOrders) {
        if (!matchedEarnIds.has(String(o.id))) {
          branchDeliveryTotal += Number(o.delivery_fee || 0);
        }
      }

      return {
        staff: branchStaff,
        vendors: branchVendors,
        orders: branchOrders,
        deliveryEarnings: branchDeliveryTotal,
      };
    },
    [staffList, shopsList, ordersList, deliveryEarnings]
  );

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === selectedBranchId) || null,
    [branches, selectedBranchId]
  );

  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter(
      (b) =>
        b.branchName.toLowerCase().includes(q) ||
        b.branchCode.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.managerName.toLowerCase().includes(q)
    );
  }, [branches, searchQuery]);

  const handleSeedDefaults = async () => {
    setIsSeeding(true);
    const res = await seedDefaultBranchesOnServer();
    setIsSeeding(false);
    if (!res.success) {
      onNotify?.(res.error || 'Could not initialize starter branches.');
      return;
    }
    onNotify?.(
      res.createdCount && res.createdCount > 0
        ? `Added ${res.createdCount} major branches (Abuja, Kaduna, Kano, Lagos)!`
        : 'All 4 starter branches already exist.'
    );
    loadAllData();
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!branchName.trim()) {
      setCreateError('Please enter a Branch Name (e.g. Kaduna Branch).');
      return;
    }
    if (!branchAddress.trim()) {
      setCreateError('Please enter the Full Branch Address.');
      return;
    }
    if (managerMode === 'create') {
      if (!newMgrName.trim() || newMgrPhone.replace(/\D/g, '').length < 10 || newMgrPassword.length < 6) {
        setCreateError(
          'New Branch Manager requires Full Name, valid Phone (10+ digits), and Password (6+ characters).'
        );
        return;
      }
    }

    const existingMgr =
      managerMode === 'existing' ? staffList.find((s) => s.id === selectedManagerId) : undefined;

    setIsCreating(true);
    const res = await createBranchOnServer({
      branchName: branchName.trim(),
      state: branchState,
      city: branchCity.trim() || branchState,
      address: branchAddress.trim(),
      phone: branchPhone.trim(),
      status: branchStatus,
      managerId: existingMgr?.id,
      managerName: existingMgr?.name,
      newManager:
        managerMode === 'create'
          ? {
              name: newMgrName.trim(),
              phone: newMgrPhone.trim(),
              password: newMgrPassword,
            }
          : undefined,
    });
    setIsCreating(false);

    if (!res.success || !res.branch) {
      setCreateError(res.error || 'Failed to create branch.');
      return;
    }

    setShowCreateModal(false);
    setCreatedBranchSummary({
      branch: res.branch,
      managerStaff: res.createdManagerStaff,
    });
    setBranchName('');
    setBranchCity('');
    setBranchAddress('');
    setBranchPhone('');
    setBranchStatus('Active');
    setManagerMode('none');
    setSelectedManagerId('');
    setNewMgrName('');
    setNewMgrPhone('');
    setNewMgrPassword('');
    onNotify?.(`Branch created: ${res.branch.branchName} (${res.branch.branchCode})`);
    loadAllData();
  };

  const handleToggleBranchStatus = async (branch: NaznetBranch) => {
    const nextStatus: BranchStatus = branch.status === 'Active' ? 'Closed' : 'Active';
    setIsUpdatingBranch(true);
    const res = await updateBranchOnServer(branch.id, { status: nextStatus });
    setIsUpdatingBranch(false);
    if (!res.success) {
      onNotify?.(res.error || 'Failed to update branch status.');
      return;
    }
    onNotify?.(`${branch.branchName} is now ${nextStatus}.`);
    loadAllData();
  };

  const handleAssignManagerSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignManagerBranch) return;
    const chosen = staffList.find((s) => s.id === assignManagerStaffId);
    setIsUpdatingBranch(true);
    const res = await updateBranchOnServer(assignManagerBranch.id, {
      managerId: chosen?.id || '',
      managerName: chosen?.name || '',
    });
    if (res.success && chosen && chosen.branchId !== assignManagerBranch.id) {
      await transferStaffBranchOnServer(chosen.id, assignManagerBranch.id);
    }
    setIsUpdatingBranch(false);
    setAssignManagerBranch(null);
    if (!res.success) {
      onNotify?.(res.error || 'Could not update Branch Manager.');
      return;
    }
    onNotify?.(
      chosen
        ? `Assigned ${chosen.name} as Manager of ${assignManagerBranch.branchName}`
        : `Cleared manager for ${assignManagerBranch.branchName}`
    );
    loadAllData();
  };

  const handleTransferStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTargetStaff || !transferDestBranchId) {
      setTransferError('Please select a destination Branch.');
      return;
    }
    if (transferDestBranchId === transferTargetStaff.branchId) {
      setTransferError('Staff member is already assigned to that branch.');
      return;
    }
    setTransferError(null);
    setIsTransferring(true);
    const res = await transferStaffBranchOnServer(transferTargetStaff.id, transferDestBranchId);
    setIsTransferring(false);
    if (!res.success) {
      setTransferError(res.error || 'Transfer failed.');
      return;
    }
    const dest = branches.find((b) => b.id === transferDestBranchId);
    onNotify?.(
      `Transferred ${transferTargetStaff.name} to ${dest?.branchName || 'new branch'}`
    );
    setTransferTargetStaff(null);
    setTransferDestBranchId('');
    loadAllData();
  };

  const handleBootstrapSuperAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    setIsUnlocking(true);
    const res = await bootstrapSuperAdminAccount({
      name: setupName.trim(),
      phone: setupPhone.trim(),
      password: setupPassword,
      state: 'Nationwide',
    });
    setIsUnlocking(false);
    if (!res.success) {
      setUnlockError(res.error || 'Could not initialize Super Admin.');
      return;
    }
    setNeedsServerAuth(false);
    loadAllData();
  };

  const handleUnlockStaffAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    setIsUnlocking(true);
    const res = await loginStaffWithCredentials(unlockIdentifier, unlockPassword);
    setIsUnlocking(false);
    if (!res.success) {
      setUnlockError(res.error || 'Invalid credentials.');
      return;
    }
    setNeedsServerAuth(false);
    loadAllData();
  };

  if (!canViewPanel) {
    return (
      <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
        <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
        <h3 className="text-lg font-black text-white">Access Denied</h3>
        <p className="text-xs text-rose-200 max-w-md mx-auto">
          Only Super Admin and Branch Managers can access Branch / Office Management.
        </p>
      </div>
    );
  }

  if (needsServerAuth) {
    return (
      <div className="max-w-lg mx-auto bg-slate-900/95 border border-purple-500/30 rounded-3xl p-6 space-y-5 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] flex items-center justify-center text-white shrink-0">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-black text-white">
              {hasSuperAdminOnServer ? 'Verify Branch Management Access' : 'Set Up Primary Super Admin'}
            </h2>
            <p className="text-xs text-slate-400">
              {hasSuperAdminOnServer
                ? 'Sign in with your Super Admin or Admin Manager Staff Code / Phone.'
                : 'Create your first Super Admin account to manage branches and staff securely.'}
            </p>
          </div>
        </div>

        {unlockError && (
          <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-700/70 text-xs text-rose-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{unlockError}</span>
          </div>
        )}

        {!hasSuperAdminOnServer ? (
          <form onSubmit={handleBootstrapSuperAdmin} className="space-y-3.5">
            <input
              type="text"
              required
              value={setupName}
              onChange={(e) => setSetupName(e.target.value)}
              placeholder="Super Admin Full Name"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
            />
            <input
              type="tel"
              required
              value={setupPhone}
              onChange={(e) => setSetupPhone(e.target.value)}
              placeholder="Phone Number (080XXXXXXXX)"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
            />
            <input
              type="password"
              required
              minLength={6}
              value={setupPassword}
              onChange={(e) => setSetupPassword(e.target.value)}
              placeholder="Password (min 6 chars)"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
            />
            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {isUnlocking ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>Create Super Admin &amp; Open Branches</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockStaffAuth} className="space-y-3.5">
            <input
              type="text"
              required
              value={unlockIdentifier}
              onChange={(e) => setUnlockIdentifier(e.target.value)}
              placeholder="Phone or Staff Code (NZN-...)"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white"
            />
            <input
              type="password"
              required
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              placeholder="Password"
              className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
            />
            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
            >
              {isUnlocking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              <span>Sign In &amp; Open Branch Management</span>
            </button>
          </form>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW B: BRANCH DETAIL PAGE & MINI-DASHBOARD
  // =========================================================================
  if (selectedBranch) {
    const metrics = getBranchMetrics(selectedBranch);
    // Group staff by Role
    const staffGroupedByRole = NAZNET_STAFF_ROLES.map((roleDef) => ({
      roleDef,
      members: metrics.staff.filter((s) => s.role === roleDef.id),
    })).filter((g) => g.members.length > 0);

    return (
      <div className="space-y-5">
        {/* Top Bar */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => setSelectedBranchId(null)}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white cursor-pointer shrink-0"
              title="Back to All Branches"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black text-white">{selectedBranch.branchName}</h2>
                <span className="font-mono text-xs font-black px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  {selectedBranch.branchCode}
                </span>
                <span
                  className={`text-[10px] font-black px-2.5 py-0.5 rounded-full border ${
                    selectedBranch.status === 'Active'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  }`}
                >
                  {selectedBranch.status}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-purple-400" />
                  {selectedBranch.address} ({selectedBranch.city}, {selectedBranch.state})
                </span>
                {selectedBranch.phone && (
                  <span className="inline-flex items-center gap-1 font-mono text-slate-300">
                    • <Phone className="w-3 h-3 text-slate-500" /> {selectedBranch.phone}
                  </span>
                )}
              </p>
              <p className="text-[11px] text-purple-300 mt-1">
                Branch Manager:{' '}
                <strong className="text-white">
                  {selectedBranch.managerName || 'Unassigned'}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isSuperAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setAssignManagerBranch(selectedBranch);
                    setAssignManagerStaffId(selectedBranch.managerId || '');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>Set Manager</span>
                </button>
                <button
                  type="button"
                  disabled={isUpdatingBranch}
                  onClick={() => handleToggleBranchStatus(selectedBranch)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black border cursor-pointer ${
                    selectedBranch.status === 'Active'
                      ? 'bg-rose-950/70 hover:bg-rose-900 text-rose-200 border-rose-700/60'
                      : 'bg-emerald-950/70 hover:bg-emerald-900 text-emerald-200 border-emerald-700/60'
                  }`}
                >
                  {selectedBranch.status === 'Active' ? 'Close Branch' : 'Reopen Branch'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* BRANCH MINI-DASHBOARD (4 KPI CARDS) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-slate-900/90 border border-purple-500/30 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-400">Total Orders in Branch</span>
              <ShoppingBag className="w-4 h-4 text-purple-400" />
            </div>
            <p className="text-2xl font-black text-white mt-1.5 tabular-nums">
              {metrics.orders.length.toLocaleString()}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">{selectedBranch.state} state orders</p>
          </div>

          <div className="bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-emerald-400">Branch Delivery Earnings</span>
              <Wallet className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-black text-emerald-300 mt-1.5 tabular-nums">
              ₦{metrics.deliveryEarnings.toLocaleString('en-NG')}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">Naznet delivery fees in branch</p>
          </div>

          <div className="bg-slate-900/90 border border-cyan-500/30 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-cyan-400">Total Staff in Branch</span>
              <Users className="w-4 h-4 text-cyan-400" />
            </div>
            <p className="text-2xl font-black text-white mt-1.5 tabular-nums">
              {metrics.staff.length}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {metrics.staff.filter((s) => s.role === 'rider').length} Riders •{' '}
              {metrics.staff.filter((s) => s.status === 'Active').length} Active
            </p>
          </div>

          <div className="bg-slate-900/90 border border-amber-500/30 rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-amber-400">Total Vendors in Branch</span>
              <Store className="w-4 h-4 text-amber-400" />
            </div>
            <p className="text-2xl font-black text-amber-300 mt-1.5 tabular-nums">
              {metrics.vendors.length}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">Linked {selectedBranch.state} shops</p>
          </div>
        </div>

        {/* STAFF IN THIS BRANCH — GROUPED BY ROLE */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-black text-white">
                Branch Staff Directory (Grouped by Role — {metrics.staff.length} Total)
              </h3>
              <p className="text-[11px] text-slate-400">
                Each staff belongs to one branch. Click "Transfer to Another Branch" to move any staff member.
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {staffGroupedByRole.map(({ roleDef, members }) => (
                <span
                  key={roleDef.id}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-black border ${roleDef.badgeClasses}`}
                >
                  {roleDef.shortLabel} ({members.length})
                </span>
              ))}
            </div>
          </div>

          {staffGroupedByRole.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No staff assigned to {selectedBranch.branchName} yet. Go to <strong>Staff Management</strong> &gt;{' '}
              <strong>Create New Staff</strong> and select this branch.
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {staffGroupedByRole.map(({ roleDef, members }) => (
                <div key={roleDef.id} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-black border ${roleDef.badgeClasses}`}
                    >
                      {roleDef.shortLabel} ({members.length})
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {members.map((member) => {
                      const canTransfer =
                        canManageTargetStaff(normalizedRole, member.role) &&
                        branches.filter((b) => b.status === 'Active' && b.id !== selectedBranch.id).length > 0;
                      return (
                        <div
                          key={member.id}
                          className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {member.photo ? (
                              <img
                                src={member.photo}
                                alt={member.name}
                                className="w-9 h-9 rounded-xl object-cover border border-purple-500/40 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs flex items-center justify-center shrink-0">
                                {(member.name || 'S').slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{member.name}</p>
                              <p className="text-[10px] font-mono text-amber-300 font-bold">
                                {member.staffCode} • <span className="text-slate-400">{member.phone}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[9px] font-black px-2 py-0.5 rounded-full ${
                                member.status === 'Active'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {member.status}
                            </span>
                            {canTransfer && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTransferTargetStaff(member);
                                  setTransferDestBranchId('');
                                  setTransferError(null);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-purple-600/25 hover:bg-purple-600/45 border border-purple-500/40 text-purple-200 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                <span>Transfer</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* VENDORS & ORDERS IN BRANCH (2-Column) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
            <div className="p-4 border-b border-slate-800">
              <h3 className="text-xs font-black text-white uppercase">
                Vendors Linked to {selectedBranch.branchName} ({metrics.vendors.length})
              </h3>
            </div>
            {metrics.vendors.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">
                No vendors linked to this branch yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-800 max-h-72 overflow-y-auto">
                {metrics.vendors.slice(0, 30).map((v) => (
                  <div key={v.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{v.name || 'Shop'}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {v.owner_name || 'Vendor'} • {v.state || selectedBranch.state} • {v.phone || ''}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                        v.status === 'approved' || v.is_approved
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {v.status || (v.is_approved ? 'approved' : 'pending')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
            <div className="p-4 border-b border-slate-800">
              <h3 className="text-xs font-black text-white uppercase">
                Recent Orders in {selectedBranch.branchName} ({metrics.orders.length})
              </h3>
            </div>
            {metrics.orders.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">
                No orders recorded in {selectedBranch.state} yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-800 max-h-72 overflow-y-auto">
                {metrics.orders.slice(0, 30).map((o) => (
                  <div key={o.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">
                        {o.buyer_name || o.customer_name || 'Customer'} •{' '}
                        <span className="font-mono text-purple-300">#{String(o.id).slice(0, 8)}</span>
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {o.delivery_location || o.delivery_address || selectedBranch.state}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-black text-amber-300 tabular-nums">
                        ₦{Number(o.total_amount || o.amount || 0).toLocaleString('en-NG')}
                      </p>
                      <p className="text-[10px] text-emerald-400">
                        Deliv: ₦{Number(o.delivery_fee || 0).toLocaleString('en-NG')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* TRANSFER STAFF MODAL */}
        {transferTargetStaff && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border border-purple-500/40 rounded-3xl overflow-hidden shadow-2xl">
              <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-white">Transfer Staff to Another Branch</h3>
                  <p className="text-[11px] text-slate-400">
                    {transferTargetStaff.name} ({transferTargetStaff.staffCode})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTransferTargetStaff(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleTransferStaffSubmit} className="p-5 space-y-4">
                {transferError && (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-700/70 text-xs text-rose-200">
                    {transferError}
                  </div>
                )}
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                  <span className="text-slate-400">Current Branch: </span>
                  <strong className="text-white">
                    {transferTargetStaff.branchName || selectedBranch.branchName}
                  </strong>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Select New Destination Branch *
                  </label>
                  <select
                    required
                    value={transferDestBranchId}
                    onChange={(e) => setTransferDestBranchId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                  >
                    <option value="">-- Choose Destination Branch --</option>
                    {branches
                      .filter((b) => b.status === 'Active' && b.id !== transferTargetStaff.branchId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.branchName} ({b.branchCode}) — {b.state}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setTransferTargetStaff(null)}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isTransferring}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isTransferring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowLeftRight className="w-3.5 h-3.5" />}
                    <span>Confirm Transfer</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ASSIGN MANAGER MODAL */}
        {assignManagerBranch && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border border-purple-500/40 rounded-3xl overflow-hidden shadow-2xl">
              <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-white">
                  Set Branch Manager — {assignManagerBranch.branchName}
                </h3>
                <button
                  type="button"
                  onClick={() => setAssignManagerBranch(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleAssignManagerSave} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Select Staff Member</label>
                  <select
                    value={assignManagerStaffId}
                    onChange={(e) => setAssignManagerStaffId(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                  >
                    <option value="">-- Unassigned --</option>
                    {staffList
                      .filter((s) => s.status === 'Active')
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.staffCode}) — {getStaffRoleDefinition(s.role).shortLabel}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignManagerBranch(null)}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isUpdatingBranch}
                    className="px-4 py-2 rounded-xl bg-[#AF2EBF] text-white text-xs font-black cursor-pointer"
                  >
                    Save Manager
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW A: BRANCHES DIRECTORY LIST
  // =========================================================================
  const totalBranchStaff = staffList.filter((s) => Boolean(s.branchId)).length;
  const activeBranchesCount = branches.filter((b) => b.status === 'Active').length;

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] flex items-center justify-center text-white shadow-lg shadow-purple-900/30 shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2 flex-wrap">
              <span>Naznet Branch / Office Management</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                {branches.length} Branches
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              Manage regional offices across Nigeria, assign Branch Managers &amp; Staff, and track branch-level orders and earnings.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isSuperAdmin && branches.length < 4 && (
            <button
              type="button"
              disabled={isSeeding}
              onClick={handleSeedDefaults}
              className="px-3.5 py-2.5 rounded-xl bg-purple-700/30 hover:bg-purple-700/50 border border-purple-500/40 text-purple-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSeeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-amber-300" />}
              <span>Add Abuja, Kaduna, Kano &amp; Lagos</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadAllData}
            className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setCreateError(null);
                setShowCreateModal(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#FF7A00] to-amber-500 hover:brightness-110 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-lg shadow-orange-900/30 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Branch</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-slate-400">Total Branches</p>
          <p className="text-2xl font-black text-white mt-1 tabular-nums">{branches.length}</p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-emerald-400">Active Offices</p>
          <p className="text-2xl font-black text-emerald-300 mt-1 tabular-nums">{activeBranchesCount}</p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-cyan-400">Assigned Branch Staff</p>
          <p className="text-2xl font-black text-cyan-300 mt-1 tabular-nums">{totalBranchStaff}</p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-amber-400">Total Vendors</p>
          <p className="text-2xl font-black text-amber-300 mt-1 tabular-nums">{shopsList.length}</p>
        </div>
      </div>

      {/* Branches Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Branch Name, Code (BR-KD-001), State, or Manager..."
              className="w-full pl-9 pr-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>
          <p className="text-[11px] text-slate-400">
            Click any branch to open its Mini-Dashboard &amp; Role-Grouped Staff
          </p>
        </div>

        {isLoading ? (
          <div className="p-10 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#AF2EBF]" />
            <span>Loading Naznet branches...</span>
          </div>
        ) : filteredBranches.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Building2 className="w-10 h-10 text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-slate-200">No Branches Created Yet</p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Add your first branch (e.g., Abuja Head Office, Kaduna Branch, Kano Branch, Lagos Branch) so you can assign staff and track state operations.
            </p>
            {isSuperAdmin && (
              <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={handleSeedDefaults}
                  disabled={isSeeding}
                  className="px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-xs font-black cursor-pointer"
                >
                  Quick-Create 4 Major Branches
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-[#FF7A00] hover:bg-orange-500 text-white text-xs font-black cursor-pointer"
                >
                  + Add Custom Branch
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-950/70 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <th className="py-3 px-4">Branch Name &amp; Code</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-4">Address</th>
                  <th className="py-3 px-4">Manager</th>
                  <th className="py-3 px-4">Total Staff</th>
                  <th className="py-3 px-4">Branch Mini-Stats</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {filteredBranches.map((branch) => {
                  const m = getBranchMetrics(branch);
                  return (
                    <tr
                      key={branch.id}
                      onClick={() => setSelectedBranchId(branch.id)}
                      className="hover:bg-slate-800/40 transition cursor-pointer"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] text-white flex items-center justify-center shrink-0">
                            <Building2 className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="font-black text-white">{branch.branchName}</p>
                            <span className="font-mono text-[10px] font-black text-amber-300">
                              {branch.branchCode}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-200">{branch.state}</p>
                        <p className="text-[10px] text-slate-500">{branch.city || branch.state}</p>
                      </td>
                      <td className="py-3.5 px-4 max-w-[220px]">
                        <p className="text-slate-300 truncate">{branch.address || '—'}</p>
                        {branch.phone && (
                          <p className="text-[10px] font-mono text-slate-500">{branch.phone}</p>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-purple-200">
                          {branch.managerName || 'Unassigned'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-black text-[11px]">
                          <Users className="w-3 h-3" />
                          <span>{m.staff.length} Staff</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <p className="text-[11px] font-bold text-slate-200">
                          {m.orders.length} Orders • {m.vendors.length} Vendors
                        </p>
                        <p className="text-[10px] font-bold text-emerald-400">
                          Deliv: ₦{m.deliveryEarnings.toLocaleString('en-NG')}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black border ${
                            branch.status === 'Active'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          }`}
                        >
                          {branch.status === 'Active' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          <span>{branch.status}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedBranchId(branch.id);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-purple-600/25 hover:bg-purple-600/45 border border-purple-500/40 text-purple-200 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Open</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CREATE NEW BRANCH MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-slate-900 border border-purple-500/40 rounded-3xl overflow-hidden shadow-2xl my-auto">
            <div className="px-5 py-4 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Building2 className="w-5 h-5 text-[#FF7A00]" />
                <div>
                  <h3 className="text-sm font-black text-white">Add New Branch / Office</h3>
                  <p className="text-[11px] text-slate-400">
                    Auto-generates Branch Code:{' '}
                    <span className="font-mono font-black text-amber-300">
                      {previewNextBranchCode(branchState, branches)}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateBranch} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {createError && (
                <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-700/70 text-xs text-rose-200 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Branch Name *</label>
                  <input
                    type="text"
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="e.g. Kaduna Branch"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">State *</label>
                  <select
                    value={branchState}
                    onChange={(e) => setBranchState(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                  >
                    {NIGERIA_STATES_ALL.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">City *</label>
                  <input
                    type="text"
                    required
                    value={branchCity}
                    onChange={(e) => setBranchCity(e.target.value)}
                    placeholder="e.g. Kaduna / Ikeja / Wuse II"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={branchPhone}
                    onChange={(e) => setBranchPhone(e.target.value)}
                    placeholder="080XXXXXXXX"
                    className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Full Office Address *</label>
                <textarea
                  rows={2}
                  required
                  value={branchAddress}
                  onChange={(e) => setBranchAddress(e.target.value)}
                  placeholder="e.g. No. 22 Ahmadu Bello Way, Kaduna"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>

              {/* Branch Manager Selector OR Create Inline */}
              <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
                <label className="block text-xs font-black text-purple-200">
                  Branch Manager (Select from Staff or Create New)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'none', label: 'Assign Later' },
                      { id: 'existing', label: 'Select Staff' },
                      { id: 'create', label: 'Create Manager' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setManagerMode(opt.id)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-black border cursor-pointer transition ${
                        managerMode === opt.id
                          ? 'bg-[#AF2EBF] text-white border-purple-400'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {managerMode === 'existing' && (
                  <select
                    value={selectedManagerId}
                    onChange={(e) => setSelectedManagerId(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs font-bold text-white"
                  >
                    <option value="">-- Select Existing Staff Member --</option>
                    {staffList
                      .filter((s) => s.status === 'Active')
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.staffCode}) — {getStaffRoleDefinition(s.role).shortLabel}
                        </option>
                      ))}
                  </select>
                )}

                {managerMode === 'create' && (
                  <div className="space-y-2.5 pt-1">
                    <input
                      type="text"
                      required
                      value={newMgrName}
                      onChange={(e) => setNewMgrName(e.target.value)}
                      placeholder="Branch Manager Full Name"
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="tel"
                        required
                        value={newMgrPhone}
                        onChange={(e) => setNewMgrPhone(e.target.value)}
                        placeholder="Manager Phone (080...)"
                        className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono text-white"
                      />
                      <div className="relative">
                        <input
                          type={showMgrPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={newMgrPassword}
                          onChange={(e) => setNewMgrPassword(e.target.value)}
                          placeholder="Login Password (6+)"
                          className="w-full pl-3 pr-9 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowMgrPass((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                        >
                          {showMgrPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Branch Status *</label>
                <select
                  value={branchStatus}
                  onChange={(e) => setBranchStatus(e.target.value as BranchStatus)}
                  className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                >
                  <option value="Active">Active</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white text-xs font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Building2 className="w-4 h-4" />}
                  <span>Save Branch &amp; Generate Code</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATED BRANCH CONFIRMATION MODAL */}
      {createdBranchSummary && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-emerald-500/40 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <h3 className="text-lg font-black text-white">Branch Created Successfully</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {createdBranchSummary.branch.branchName} • {createdBranchSummary.branch.state}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-950 border-2 border-dashed border-amber-400/60 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
                Generated Branch Code
              </span>
              <p className="text-3xl font-mono font-black text-white">
                {createdBranchSummary.branch.branchCode}
              </p>
              <button
                type="button"
                onClick={() => handleCopyCode(createdBranchSummary.branch.branchCode)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#FF7A00] text-white text-xs font-black cursor-pointer"
              >
                {copiedCode === createdBranchSummary.branch.branchCode ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Branch Code</span>
                  </>
                )}
              </button>
            </div>

            {createdBranchSummary.managerStaff && (
              <div className="p-3.5 rounded-2xl bg-purple-950/50 border border-purple-500/40 text-xs space-y-1">
                <p className="font-black text-purple-200">Branch Manager Created</p>
                <p className="text-white font-bold">{createdBranchSummary.managerStaff.name}</p>
                <p className="font-mono font-black text-amber-300">
                  Staff Code: {createdBranchSummary.managerStaff.staffCode}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setCreatedBranchSummary(null)}
              className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
