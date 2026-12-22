import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Search,
  Copy,
  Check,
  ShieldCheck,
  ShieldAlert,
  Ban,
  CheckCircle2,
  Trash2,
  Upload,
  Loader2,
  Eye,
  EyeOff,
  X,
  Users,
  Store,
  MapPin,
  Phone,
  Calendar,
  Activity,
  Lock,
  KeyRound,
  RefreshCw,
  Building2,
  ArrowLeftRight,
  Sparkles,
  Pencil,
} from 'lucide-react';
import {
  NaznetBranch,
  fetchBranchesFromServer,
  getStateBranchCode,
  seedDefaultBranchesOnServer,
  transferStaffBranchOnServer,
} from '../../lib/branchManagement';
import {
  NAZNET_STAFF_ROLES,
  NaznetStaffRole,
  ReferredVendorRecord,
  StaffLogEntry,
  StaffProfile,
  bootstrapSuperAdminAccount,
  canManageTargetStaff,
  checkStaffBootstrapStatus,
  createStaffMemberOnServer,
  deleteStaffMemberOnServer,
  editStaffMemberOnServer,
  fetchAllReferredVendors,
  fetchStaffListFromServer,
  fetchStaffLogsFromServer,
  filterVendorsForStaff,
  getStaffRoleDefinition,
  loginStaffWithCredentials,
  normalizeStaffRole,
  resetStaffPasswordOnServer,
  seedNineStaffRolesOnServer,
  updateStaffStatusOnServer,
} from '../../lib/staffManagement';
import {
  PerStaffReferralStat,
  fetchStaffCommissionsReport,
} from '../../lib/staffCommissions';
import { NIGERIA_STATES_ALL } from '../../data/nigeriaDirectoryCatalog';
import { uploadShopDocumentToSupabase } from '../../lib/nigeriaDirectory';

interface StaffManagementPanelProps {
  callerRole: string;
  callerStaffId?: string;
  onNotify?: (msg: string) => void;
}

export const StaffManagementPanel: React.FC<StaffManagementPanelProps> = ({
  callerRole,
  callerStaffId,
  onNotify,
}) => {
  const normalizedCallerRole = normalizeStaffRole(callerRole);
  const isSuperAdmin = normalizedCallerRole === 'super_admin';
  const canViewPanel =
    normalizedCallerRole === 'super_admin' || normalizedCallerRole === 'branch_manager';

  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [branches, setBranches] = useState<NaznetBranch[]>([]);
  const [staffLogs, setStaffLogs] = useState<StaffLogEntry[]>([]);
  const [referredVendors, setReferredVendors] = useState<ReferredVendorRecord[]>([]);
  const [perStaffStats, setPerStaffStats] = useState<Record<string, PerStaffReferralStat>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSeedingBranches, setIsSeedingBranches] = useState(false);
  const [needsServerAuth, setNeedsServerAuth] = useState(false);
  const [hasSuperAdminOnServer, setHasSuperAdminOnServer] = useState(true);
  const [activeTab, setActiveTab] = useState<'directory' | 'logs'>('directory');

  // Seed All 9 Roles Modal
  const [showSeed9Modal, setShowSeed9Modal] = useState(false);
  const [seed9Password, setSeed9Password] = useState('');
  const [isSeeding9, setIsSeeding9] = useState(false);
  const [seed9Error, setSeed9Error] = useState<string | null>(null);

  // Edit Staff Modal
  const [editingStaff, setEditingStaff] = useState<StaffProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<NaznetStaffRole>('market_manager');
  const [editState, setEditState] = useState('Nationwide');
  const [editBranchId, setEditBranchId] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Reset Password Modal
  const [resetPwdStaff, setResetPwdStaff] = useState<StaffProfile | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetPwdError, setResetPwdError] = useState<string | null>(null);
  const [isResettingPwd, setIsResettingPwd] = useState(false);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create Staff Modal (Branch REQUIRED at TOP before Role)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<NaznetStaffRole>('market_manager');
  const [stateAssigned, setStateAssigned] = useState('Nationwide');
  const [photoUrl, setPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Transfer Staff Branch Modal
  const [transferStaff, setTransferStaff] = useState<StaffProfile | null>(null);
  const [transferBranchId, setTransferBranchId] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [isTransferring, setIsTransferring] = useState(false);

  // Newly created staff celebration modal (Big Staff Code + Copy button)
  const [newlyCreatedStaff, setNewlyCreatedStaff] = useState<StaffProfile | null>(null);

  // Vendors Brought inspection modal
  const [inspectVendorsStaff, setInspectVendorsStaff] = useState<StaffProfile | null>(null);

  // Action busy state
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);
  const [confirmDeleteStaff, setConfirmDeleteStaff] = useState<StaffProfile | null>(null);

  // Inline Super Admin Claim / Unlock state (for server-verified Bearer token)
  const [unlockIdentifier, setUnlockIdentifier] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [setupName, setSetupName] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const loadAllData = useCallback(async () => {
    setIsLoading(true);
    const [listRes, branchesRes, vendorsRes] = await Promise.all([
      fetchStaffListFromServer(),
      fetchBranchesFromServer(),
      fetchAllReferredVendors(),
    ]);
    setReferredVendors(vendorsRes);

    if (listRes.requiresAuth) {
      setNeedsServerAuth(true);
      const boot = await checkStaffBootstrapStatus();
      setHasSuperAdminOnServer(boot.hasSuperAdmin);
      setIsLoading(false);
      return;
    }

    setNeedsServerAuth(false);
    if (branchesRes.success) {
      setBranches(branchesRes.items);
    }
    if (listRes.success) {
      setStaffList(listRes.items);
      const [logs, commReport] = await Promise.all([
        fetchStaffLogsFromServer(),
        fetchStaffCommissionsReport(),
      ]);
      setStaffLogs(logs);
      if (commReport.success && commReport.report?.perStaffStats) {
        setPerStaffStats(commReport.report.perStaffStats);
      }
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (canViewPanel) {
      loadAllData();
    }
  }, [canViewPanel, loadAllData]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      onNotify?.(`Copied Staff Code: ${code}`);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
    } catch {
      onNotify?.(`Staff Code: ${code}`);
    }
  };

  const handlePhotoUpload = async (file: File) => {
    setUploadingPhoto(true);
    setCreateError(null);
    const res = await uploadShopDocumentToSupabase(`staff_${Date.now()}`, 'owner', file);
    setUploadingPhoto(false);
    if (res.success && res.publicUrl) {
      setPhotoUrl(res.publicUrl);
    } else {
      setCreateError(res.error || 'Could not upload photo. You can still create staff without a photo.');
    }
  };

  const activeBranches = useMemo(
    () => branches.filter((b) => b.status === 'Active'),
    [branches]
  );

  const selectedBranchObj = useMemo(
    () => activeBranches.find((b) => b.id === selectedBranchId) || null,
    [activeBranches, selectedBranchId]
  );

  const handleQuickSeedBranches = async () => {
    setIsSeedingBranches(true);
    setCreateError(null);
    const res = await seedDefaultBranchesOnServer();
    setIsSeedingBranches(false);
    if (!res.success) {
      setCreateError(res.error || 'Could not create starter branches.');
      return;
    }
    if (res.items && res.items.length > 0) {
      setBranches(res.items);
      const firstActive = res.items.find((b) => b.status === 'Active');
      if (firstActive) {
        setSelectedBranchId(firstActive.id);
        setStateAssigned(firstActive.state);
      }
    }
    onNotify?.('Starter branches created (Abuja, Kaduna, Kano, Lagos)');
  };

  const handleCreateStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!selectedBranchId) {
      setCreateError('Please select a Branch first. Staff cannot be created without a Branch.');
      return;
    }
    if (!fullName.trim()) {
      setCreateError('Please enter Full Name.');
      return;
    }
    if (phone.replace(/\D/g, '').length < 10) {
      setCreateError('Please enter a valid Phone Number (at least 10 digits).');
      return;
    }
    if (password.length < 6) {
      setCreateError('Password must be at least 6 characters.');
      return;
    }
    if (role === 'super_admin' && !isSuperAdmin) {
      setCreateError('Access Denied: Admin Manager cannot create a Super Admin.');
      return;
    }

    setIsCreating(true);
    const res = await createStaffMemberOnServer({
      branchId: selectedBranchId,
      name: fullName.trim(),
      phone: phone.trim(),
      password,
      role,
      state: selectedBranchObj?.state || stateAssigned,
      photo: photoUrl || undefined,
    });
    setIsCreating(false);

    if (!res.success || !res.staff) {
      setCreateError(res.error || 'Could not create staff member.');
      return;
    }

    setShowCreateModal(false);
    setNewlyCreatedStaff(res.staff);
    setSelectedBranchId('');
    setFullName('');
    setPhone('');
    setPassword('');
    setPhotoUrl('');
    setRole('market_manager');
    setStateAssigned('Nationwide');
    onNotify?.(`Staff created: ${res.staff.name} (${res.staff.staffCode})`);
    loadAllData();
  };

  const handleTransferStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferStaff || !transferBranchId) {
      setTransferError('Please select a new Branch.');
      return;
    }
    if (transferBranchId === transferStaff.branchId) {
      setTransferError('Staff member is already in that Branch.');
      return;
    }
    setTransferError(null);
    setIsTransferring(true);
    const res = await transferStaffBranchOnServer(transferStaff.id, transferBranchId);
    setIsTransferring(false);
    if (!res.success) {
      setTransferError(res.error || 'Could not transfer staff.');
      return;
    }
    const targetB = branches.find((b) => b.id === transferBranchId);
    onNotify?.(`Transferred ${transferStaff.name} to ${targetB?.branchName || 'new branch'}`);
    setTransferStaff(null);
    setTransferBranchId('');
    loadAllData();
  };

  const handleToggleStatus = async (staff: StaffProfile) => {
    if (!canManageTargetStaff(normalizedCallerRole, staff.role)) {
      onNotify?.('Access Denied: You cannot modify a Super Admin account.');
      return;
    }
    const nextStatus = staff.status === 'Active' ? 'Suspended' : 'Active';
    setBusyStaffId(staff.id);
    const res = await updateStaffStatusOnServer(staff.id, nextStatus);
    setBusyStaffId(null);
    if (!res.success) {
      onNotify?.(res.error || 'Failed to update staff status.');
      return;
    }
    onNotify?.(`${staff.name} is now ${nextStatus}.`);
    loadAllData();
  };

  const handleDeleteStaff = async (staff: StaffProfile) => {
    setBusyStaffId(staff.id);
    const res = await deleteStaffMemberOnServer(staff.id);
    setBusyStaffId(null);
    setConfirmDeleteStaff(null);
    if (!res.success) {
      onNotify?.(res.error || 'Failed to delete staff member.');
      return;
    }
    onNotify?.(`Removed ${staff.name} (${staff.staffCode}).`);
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
    if (!res.success || !res.staff) {
      setUnlockError(res.error || 'Could not initialize Super Admin.');
      return;
    }
    setNewlyCreatedStaff(res.staff);
    setNeedsServerAuth(false);
    onNotify?.(`Super Admin ready! Staff Code: ${res.staff.staffCode}`);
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
    setUnlockIdentifier('');
    setUnlockPassword('');
    onNotify?.(`Signed in as ${res.staff?.name} (${res.staff?.staffCode})`);
    loadAllData();
  };

  const creatableRoles = useMemo(
    () => NAZNET_STAFF_ROLES.filter((r) => (isSuperAdmin ? true : r.id !== 'super_admin')),
    [isSuperAdmin]
  );

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffList.filter((s) => {
      if (roleFilter !== 'all' && s.role !== roleFilter) return false;
      if (branchFilter !== 'all' && s.branchId !== branchFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.staffCode.toLowerCase().includes(q) ||
        (s.branchName || '').toLowerCase().includes(q) ||
        s.state.toLowerCase().includes(q) ||
        getStaffRoleDefinition(s.role).label.toLowerCase().includes(q)
      );
    });
  }, [staffList, searchQuery, roleFilter, branchFilter]);

  if (!canViewPanel) {
    return (
      <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
        <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
        <h3 className="text-lg font-black text-white">Access Denied</h3>
        <p className="text-xs text-rose-200 max-w-md mx-auto">
          Only Super Admin and Admin Manager can access Staff Management.
        </p>
      </div>
    );
  }

  // First-run Super Admin setup OR Staff Bearer sign-in gate
  if (needsServerAuth) {
    return (
      <div className="max-w-lg mx-auto bg-slate-900/95 border border-purple-500/30 rounded-3xl p-6 space-y-5 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] flex items-center justify-center text-white shrink-0">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-black text-white">
              {hasSuperAdminOnServer ? 'Verify Staff Management Access' : 'Set Up Primary Super Admin'}
            </h2>
            <p className="text-xs text-slate-400">
              {hasSuperAdminOnServer
                ? 'Sign in with your Super Admin or Admin Manager Phone / Staff Code to manage staff securely.'
                : 'Create your first Super Admin credential in PocketBase to unlock Staff Management.'}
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
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Super Admin Full Name *</label>
              <input
                type="text"
                required
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="e.g. Jafaru Sani"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Phone Number *</label>
              <input
                type="tel"
                required
                value={setupPhone}
                onChange={(e) => setSetupPhone(e.target.value)}
                placeholder="080XXXXXXXX"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Create Password (min 6 chars) *</label>
              <input
                type="password"
                required
                minLength={6}
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="Choose a strong password"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isUnlocking ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>Create Super Admin &amp; Unlock Staff Management</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockStaffAuth} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Phone Number or Staff Code *</label>
              <input
                type="text"
                required
                value={unlockIdentifier}
                onChange={(e) => setUnlockIdentifier(e.target.value)}
                placeholder="080XXXXXXXX or NZN-SAD-XXXX"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Password *</label>
              <input
                type="password"
                required
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Enter staff password"
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isUnlocking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              <span>Sign In &amp; Open Staff Management</span>
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Header + Create New Staff CTA */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] flex items-center justify-center text-white shadow-lg shadow-purple-900/30 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
              <span>Naznet Market Staff Management</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                {staffList.length} Staff
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {isSuperAdmin
                ? 'Super Admin Control: Create staff across all 9 roles, track vendor referrals, and suspend accounts.'
                : 'Admin Manager Control: Create and manage operational staff (Super Admin accounts are protected).'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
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
                setSeed9Error(null);
                setSeed9Password('');
                setShowSeed9Modal(true);
              }}
              className="px-3.5 py-2.5 rounded-xl bg-purple-600/25 hover:bg-purple-600/35 border border-purple-500/40 text-purple-200 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Setup All 9 Staff Roles</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreateModal(true);
            }}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#FF7A00] to-amber-500 hover:brightness-110 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-lg shadow-orange-900/30 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Create New Staff</span>
          </button>
        </div>
      </div>

      {/* Summary Stats Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-slate-400">Total Staff</p>
          <p className="text-2xl font-black text-white mt-1 tabular-nums">{staffList.length}</p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-emerald-400">Active Staff</p>
          <p className="text-2xl font-black text-emerald-300 mt-1 tabular-nums">
            {staffList.filter((s) => s.status === 'Active').length}
          </p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-rose-400">Suspended</p>
          <p className="text-2xl font-black text-rose-300 mt-1 tabular-nums">
            {staffList.filter((s) => s.status === 'Suspended').length}
          </p>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold text-amber-400">Vendors Referred</p>
          <p className="text-2xl font-black text-amber-300 mt-1 tabular-nums">{referredVendors.length}</p>
        </div>
      </div>

      {/* Sub-navigation: Staff Directory vs Activity Logs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition ${
            activeTab === 'directory'
              ? 'bg-[#AF2EBF] text-white'
              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Staff List ({staffList.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition ${
            activeTab === 'logs'
              ? 'bg-[#AF2EBF] text-white'
              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Staff Logs ({staffLogs.length})</span>
        </button>
      </div>

      {/* TAB 1: STAFF DIRECTORY */}
      {activeTab === 'directory' && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by Name, Staff Code (NZN-...), Phone, or State..."
                className="w-full pl-9 pr-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.branchName} ({b.branchCode})
                </option>
              ))}
            </select>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
            >
              <option value="all">All Roles</option>
              {NAZNET_STAFF_ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          {isLoading ? (
            <div className="p-10 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-[#AF2EBF]" />
              <span>Loading Naznet staff directory...</span>
            </div>
          ) : filteredStaff.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Users className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-300">No staff members found</p>
              <p className="text-xs text-slate-500">
                Click "Create New Staff" above to select a Branch, assign a Role, and generate a Staff Code.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-950/70 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-800">
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-4">Branch</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Staff Code</th>
                    <th className="py-3 px-4">Phone &amp; State</th>
                    <th className="py-3 px-4">Vendors Invited</th>
                    <th className="py-3 px-4">Total Commission Paid</th>
                    <th className="py-3 px-4">Total Sales from Referrals</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-xs">
                  {filteredStaff.map((staff) => {
                    const roleDef = getStaffRoleDefinition(staff.role);
                    const staffVendors = filterVendorsForStaff(referredVendors, staff.id, staff.staffCode);
                    const stats = perStaffStats[staff.id];
                    const invitedCount = Math.max(staffVendors.length, stats?.vendorsInvited || 0);
                    const commissionPaid = Math.max(
                      Number(staff.totalCommissionEarned || 0),
                      Number(stats?.totalCommissionPaid || 0)
                    );
                    const referralSales = Number(stats?.totalReferredSales || 0);
                    const canManage =
                      canManageTargetStaff(normalizedCallerRole, staff.role) &&
                      staff.id !== callerStaffId;

                    return (
                      <tr key={staff.id} className="hover:bg-slate-800/30 transition">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            {staff.photo ? (
                              <img
                                src={staff.photo}
                                alt={staff.name}
                                className="w-9 h-9 rounded-xl object-cover border border-purple-500/40 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#4F2EBF] to-[#AF2EBF] text-white font-black text-xs flex items-center justify-center shrink-0">
                                {(staff.name || 'S').slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-bold text-white truncate">{staff.name}</p>
                              <p className="text-[10px] text-slate-500 truncate">{roleDef.shortLabel}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          {staff.branchName ? (
                            <div>
                              <p className="font-bold text-purple-200 whitespace-nowrap flex items-center gap-1">
                                <Building2 className="w-3 h-3 text-purple-400 shrink-0" />
                                <span>{staff.branchName}</span>
                              </p>
                              {staff.branchCode && (
                                <span className="font-mono text-[10px] text-slate-400">
                                  {staff.branchCode}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500 italic">Head Office / Global</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[10px] font-black border whitespace-nowrap ${roleDef.badgeClasses}`}
                          >
                            {roleDef.shortLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="inline-flex items-center gap-1.5 bg-slate-950 border border-slate-700 px-2.5 py-1 rounded-lg">
                            <span className="font-mono font-black text-amber-300 text-[11px]">
                              {staff.staffCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(staff.staffCode)}
                              className="text-slate-400 hover:text-white cursor-pointer"
                              title="Copy Staff Code"
                            >
                              {copiedCode === staff.staffCode ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-0.5">
                            <p className="font-mono text-slate-200 flex items-center gap-1">
                              <Phone className="w-3 h-3 text-slate-500" />
                              <span>{staff.phone}</span>
                            </p>
                            <p className="text-[10px] text-slate-400 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-500" />
                              <span>{staff.state || 'Nationwide'}</span>
                            </p>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setInspectVendorsStaff(staff)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-black text-[11px] cursor-pointer transition"
                          >
                            <Store className="w-3 h-3" />
                            <span>{invitedCount} Vendors</span>
                          </button>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-black text-emerald-400">
                            ₦{commissionPaid.toLocaleString()}
                          </span>
                          <p className="text-[10px] text-slate-500">
                            Wallet: ₦{Number(stats?.walletBalance ?? staff.walletBalance ?? 0).toLocaleString()}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-bold text-white">
                            ₦{referralSales.toLocaleString()}
                          </span>
                          <p className="text-[10px] text-slate-500">
                            {stats?.totalOrders || 0} orders
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black border ${
                              staff.status === 'Active'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            }`}
                          >
                            {staff.status === 'Active' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <Ban className="w-3 h-3" />
                            )}
                            <span>{staff.status}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {canManage ? (
                            <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                              <button
                                type="button"
                                disabled={busyStaffId === staff.id}
                                onClick={() => {
                                  setEditingStaff(staff);
                                  setEditName(staff.name);
                                  setEditPhone(staff.phone);
                                  setEditRole(normalizeStaffRole(staff.role));
                                  setEditState(staff.state || 'Nationwide');
                                  setEditBranchId(staff.branchId || '');
                                  setEditError(null);
                                }}
                                className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                title="Edit Staff"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyStaffId === staff.id}
                                onClick={() => {
                                  setResetPwdStaff(staff);
                                  setResetNewPwd('');
                                  setResetPwdError(null);
                                }}
                                className="px-2 py-1.5 rounded-lg bg-amber-950/60 hover:bg-amber-900/60 text-amber-200 border border-amber-700/50 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                title="Reset Password"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>Reset Pass</span>
                              </button>
                              {activeBranches.length > 0 && (
                                <button
                                  type="button"
                                  disabled={busyStaffId === staff.id}
                                  onClick={() => {
                                    setTransferStaff(staff);
                                    setTransferBranchId('');
                                    setTransferError(null);
                                  }}
                                  className="px-2 py-1.5 rounded-lg bg-purple-950/70 hover:bg-purple-900/70 text-purple-200 border border-purple-700/60 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                                  title="Transfer to Another Branch"
                                >
                                  <ArrowLeftRight className="w-3 h-3" />
                                  <span>Transfer</span>
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyStaffId === staff.id}
                                onClick={() => handleToggleStatus(staff)}
                                className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black border cursor-pointer transition disabled:opacity-50 ${
                                  staff.status === 'Active'
                                    ? 'bg-rose-950/70 hover:bg-rose-900/70 text-rose-200 border-rose-700/60'
                                    : 'bg-emerald-950/70 hover:bg-emerald-900/70 text-emerald-200 border-emerald-700/60'
                                }`}
                              >
                                {busyStaffId === staff.id
                                  ? '...'
                                  : staff.status === 'Active'
                                  ? 'Deactivate'
                                  : 'Activate'}
                              </button>
                              <button
                                type="button"
                                disabled={busyStaffId === staff.id}
                                onClick={() => setConfirmDeleteStaff(staff)}
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-700 cursor-pointer"
                                title="Delete Staff"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-500 inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              <span>Protected</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STAFF LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
          {staffLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No staff activity logs recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {staffLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-white">{log.action}</span>
                      {log.staffCode && (
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-amber-300">
                          {log.staffCode}
                        </span>
                      )}
                      <span className="text-[11px] text-purple-300 font-semibold">{log.staffName}</span>
                    </div>
                    {log.details && <p className="text-xs text-slate-400 mt-0.5">{log.details}</p>}
                  </div>
                  <span className="text-[10px] text-slate-500 whitespace-nowrap">
                    {log.created ? new Date(log.created).toLocaleString('en-NG') : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: CREATE NEW STAFF FORM */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-slate-900 border border-purple-500/40 rounded-3xl overflow-hidden shadow-2xl my-auto">
              <div className="px-5 py-4 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <UserPlus className="w-5 h-5 text-[#FF7A00]" />
                  <div>
                    <h3 className="text-sm font-black text-white">Create New Staff</h3>
                    <p className="text-[11px] text-slate-400">
                      Flow: Select Branch → Role → Details → Auto-generate Code (NZN-BRANCH-ROLE-XXXX)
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

              <form onSubmit={handleCreateStaffSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
                {createError && (
                  <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-700/70 text-xs text-rose-200 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{createError}</span>
                  </div>
                )}

                {/* STEP 1 (REQUIRED AT TOP BEFORE ROLE): SELECT BRANCH */}
                <div className="p-3.5 rounded-2xl bg-purple-950/40 border border-purple-500/40 space-y-2">
                  <label className="block text-xs font-black text-purple-200 flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-[#FF7A00]" />
                    <span>1. Select Branch (Required) *</span>
                  </label>
                  {activeBranches.length === 0 ? (
                    <div className="space-y-2">
                      <p className="text-[11px] text-amber-200">
                        No Active Branches exist yet. Staff cannot be created without selecting a Branch.
                      </p>
                      <button
                        type="button"
                        disabled={isSeedingBranches}
                        onClick={handleQuickSeedBranches}
                        className="px-3.5 py-2 rounded-xl bg-[#FF7A00] hover:bg-orange-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isSeedingBranches ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>Create Starter Branches (Abuja, Kaduna, Kano, Lagos)</span>
                      </button>
                    </div>
                  ) : (
                    <select
                      required
                      value={selectedBranchId}
                      onChange={(e) => {
                        const bid = e.target.value;
                        setSelectedBranchId(bid);
                        const found = activeBranches.find((b) => b.id === bid);
                        if (found) setStateAssigned(found.state);
                      }}
                      className="w-full px-3 py-2.5 bg-slate-950 border border-purple-500/50 rounded-xl text-xs font-black text-white focus:outline-none focus:border-[#FF7A00]"
                    >
                      <option value="">-- Select Branch First --</option>
                      {activeBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.branchName} ({b.branchCode}) — {b.state}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* STEP 2: SELECT ROLE & STATE */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">2. Select Role *</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as NaznetStaffRole)}
                      className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                    >
                      {creatableRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">State Assigned *</label>
                    <select
                      value={stateAssigned}
                      onChange={(e) => setStateAssigned(e.target.value)}
                      className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                    >
                      <option value="Nationwide">Nationwide (All States)</option>
                      {NIGERIA_STATES_ALL.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Role + Branch Code Format Preview */}
                {(() => {
                  const selectedDef = getStaffRoleDefinition(role);
                  const branchTag = selectedBranchObj
                    ? getStateBranchCode(selectedBranchObj.state)
                    : 'BRANCH';
                  return (
                    <div className="p-3 rounded-2xl bg-slate-950/90 border border-purple-800/50 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <span className="font-black text-purple-200">{selectedDef.label}</span>
                        <span className="font-mono text-[10px] font-bold text-amber-300">
                          Code Format: NZN-{branchTag}-{selectedDef.codePrefix}-XXXX
                        </span>
                      </div>
                      <p className="text-slate-400">{selectedDef.summary}</p>
                    </div>
                  );
                })()}

                {/* STEP 3: STAFF PHOTO, NAME, PHONE, PASSWORD */}
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-2xl bg-slate-950 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                    {photoUrl ? (
                      <img src={photoUrl} alt="Staff preview" className="w-full h-full object-cover" />
                    ) : (
                      <Users className="w-7 h-7 text-slate-600" />
                    )}
                  </div>
                  <div className="flex-1">
                    <label className="block text-xs font-bold text-slate-300 mb-1">Staff Photo (Optional)</label>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white cursor-pointer">
                      {uploadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#FF7A00]" />
                      )}
                      <span>{uploadingPhoto ? 'Uploading...' : photoUrl ? 'Change Photo' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) handlePhotoUpload(f);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">3. Full Name *</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Musa Ibrahim"
                      className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">Phone Number *</label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="080XXXXXXXX"
                      className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono text-white focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Login Password *</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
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
                    disabled={isCreating || uploadingPhoto || !selectedBranchId}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white text-xs font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                    <span>Create Staff &amp; Generate Code</span>
                  </button>
                </div>
              </form>
          </div>
        </div>
      )}

      {/* MODAL 2: BIG STAFF CODE GENERATED CARD WITH COPY BUTTON */}
      {newlyCreatedStaff && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-emerald-500/40 rounded-3xl p-6 text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto text-emerald-400">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div>
              <h3 className="text-lg font-black text-white">Staff Account Created</h3>
              <p className="text-xs text-slate-400 mt-1">
                {newlyCreatedStaff.name} • {getStaffRoleDefinition(newlyCreatedStaff.role).shortLabel}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-950 border-2 border-dashed border-amber-400/60 space-y-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-300 block">
                Staff Code &amp; Vendor Referral Code
              </span>
              <p className="text-3xl font-mono font-black tracking-wider text-white select-all">
                {newlyCreatedStaff.staffCode}
              </p>
              <button
                type="button"
                onClick={() => handleCopyCode(newlyCreatedStaff.staffCode)}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FF7A00] hover:bg-orange-500 text-white text-xs font-black cursor-pointer"
              >
                {copiedCode === newlyCreatedStaff.staffCode ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy Staff Code</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-slate-400">
              This staff member can sign in using <strong className="text-white">{newlyCreatedStaff.staffCode}</strong> or{' '}
              <strong className="text-white">{newlyCreatedStaff.phone}</strong> with their password. Vendors who register
              using this code are automatically credited to them.
            </p>

            <button
              type="button"
              onClick={() => setNewlyCreatedStaff(null)}
              className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* MODAL 3: INSPECT VENDORS REFERRED BY STAFF */}
      {inspectVendorsStaff && (() => {
        const list = filterVendorsForStaff(
          referredVendors,
          inspectVendorsStaff.id,
          inspectVendorsStaff.staffCode
        );
        return (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl overflow-hidden shadow-2xl">
              <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-white">
                    Vendors Brought by {inspectVendorsStaff.name}
                  </h3>
                  <p className="text-[11px] text-amber-300 font-mono font-bold">
                    Referral Code: {inspectVendorsStaff.staffCode} ({list.length} total)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectVendorsStaff(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 max-h-80 overflow-y-auto space-y-2">
                {list.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    No vendors registered with {inspectVendorsStaff.staffCode} yet.
                  </p>
                ) : (
                  list.map((v) => (
                    <div
                      key={v.shopId}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{v.shopName}</p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {v.ownerName} • {v.phone} • {v.state || 'Nigeria'}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                          v.status === 'approved'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {v.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL 4: TRANSFER STAFF TO ANOTHER BRANCH */}
      {transferStaff && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-purple-500/40 rounded-3xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-white">Transfer to Another Branch</h3>
                <p className="text-[11px] text-slate-400">
                  {transferStaff.name} ({transferStaff.staffCode})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferStaff(null)}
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
                <strong className="text-white">{transferStaff.branchName || 'Unassigned'}</strong>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Select New Branch *
                </label>
                <select
                  required
                  value={transferBranchId}
                  onChange={(e) => setTransferBranchId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-bold text-white"
                >
                  <option value="">-- Choose Destination Branch --</option>
                  {activeBranches
                    .filter((b) => b.id !== transferStaff.branchId)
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
                  onClick={() => setTransferStaff(null)}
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

      {/* MODAL 5: CONFIRM DELETE */}
      {confirmDeleteStaff && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-rose-700/60 rounded-3xl p-5 space-y-4">
            <h3 className="text-sm font-black text-white">Remove Staff Member?</h3>
            <p className="text-xs text-slate-300">
              Remove <strong>{confirmDeleteStaff.name}</strong> ({confirmDeleteStaff.staffCode})? They will no longer be
              able to log in.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteStaff(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteStaff(confirmDeleteStaff)}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-black text-white cursor-pointer"
              >
                Remove Staff
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: SETUP ALL 9 STAFF ROLES */}
      {showSeed9Modal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSeed9Error(null);
              if (seed9Password.trim().length < 6) {
                setSeed9Error('Initial password must be at least 6 characters.');
                return;
              }
              setIsSeeding9(true);
              const res = await seedNineStaffRolesOnServer(seed9Password.trim());
              setIsSeeding9(false);
              if (!res.success) {
                setSeed9Error(res.error || 'Failed to seed 9 staff roles.');
                return;
              }
              setShowSeed9Modal(false);
              onNotify?.(
                res.createdCount
                  ? `Created ${res.createdCount} staff role account(s) successfully!`
                  : 'All 9 staff roles are already set up.'
              );
              await loadAllData();
            }}
            className="w-full max-w-md bg-slate-900 border border-purple-500/40 rounded-3xl p-5 space-y-4"
          >
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-400" />
              Setup All 9 Naznet Staff Roles
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Automatically creates any missing role among the 9 standard staff roles (
              <span className="font-mono text-amber-300">NZN-ADM-1001</span> to{' '}
              <span className="font-mono text-amber-300">NZN-VER-8001</span>) with their dedicated dashboards.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Initial Password for New Staff Accounts (min 6 chars)
              </label>
              <input
                type="password"
                value={seed9Password}
                onChange={(e) => setSeed9Password(e.target.value)}
                placeholder="Enter secure initial password"
                required
                minLength={6}
                className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
              />
            </div>
            {seed9Error && <p className="text-xs font-bold text-rose-400">{seed9Error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSeed9Modal(false)}
                disabled={isSeeding9}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSeeding9}
                className="px-4 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9722a5] text-xs font-black text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSeeding9 && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Create Missing Roles</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 7: EDIT STAFF */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setEditError(null);
              setIsSavingEdit(true);
              const res = await editStaffMemberOnServer(editingStaff.id, {
                name: editName.trim(),
                phone: editPhone.trim(),
                role: editRole,
                state: editState,
                branchId: editBranchId || undefined,
              });
              setIsSavingEdit(false);
              if (!res.success) {
                setEditError(res.error || 'Failed to update staff.');
                return;
              }
              setEditingStaff(null);
              onNotify?.(`Updated ${editName.trim()} (${editingStaff.staffCode})`);
              await loadAllData();
            }}
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-3.5"
          >
            <h3 className="text-base font-black text-white">
              Edit Staff — <span className="font-mono text-amber-300">{editingStaff.staffCode}</span>
            </h3>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Full Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Phone Number</label>
              <input
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                required
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Role</label>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as NaznetStaffRole)}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
              >
                {NAZNET_STAFF_ROLES.filter((r) => isSuperAdmin || r.id !== 'super_admin').map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Branch</label>
                <select
                  value={editBranchId}
                  onChange={(e) => setEditBranchId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                >
                  <option value="">Head Office</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branchName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">State</label>
                <select
                  value={editState}
                  onChange={(e) => setEditState(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white"
                >
                  <option value="Nationwide">Nationwide</option>
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {editError && <p className="text-xs font-bold text-rose-400">{editError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                disabled={isSavingEdit}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black text-white cursor-pointer"
              >
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 8: RESET STAFF PASSWORD */}
      {resetPwdStaff && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setResetPwdError(null);
              if (resetNewPwd.length < 6) {
                setResetPwdError('New password must be at least 6 characters.');
                return;
              }
              setIsResettingPwd(true);
              const res = await resetStaffPasswordOnServer(resetPwdStaff.id, resetNewPwd);
              setIsResettingPwd(false);
              if (!res.success) {
                setResetPwdError(res.error || 'Password reset failed.');
                return;
              }
              setResetPwdStaff(null);
              onNotify?.(res.message || `Password updated for ${resetPwdStaff.name}`);
            }}
            className="w-full max-w-sm bg-slate-900 border border-amber-500/40 rounded-3xl p-5 space-y-4"
          >
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-amber-400" />
              Reset Password
            </h3>
            <p className="text-xs text-slate-300">
              Set a new login password for <strong>{resetPwdStaff.name}</strong> (
              <span className="font-mono text-amber-300">{resetPwdStaff.staffCode}</span>).
            </p>
            <input
              type="password"
              value={resetNewPwd}
              onChange={(e) => setResetNewPwd(e.target.value)}
              placeholder="New password (min 6 chars)"
              required
              minLength={6}
              className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
            />
            {resetPwdError && <p className="text-xs font-bold text-rose-400">{resetPwdError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetPwdStaff(null)}
                disabled={isResettingPwd}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isResettingPwd}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-black text-white cursor-pointer"
              >
                {isResettingPwd ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
