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
  Activity,
  Lock,
  KeyRound,
  RefreshCw,
  Pencil,
  Sparkles,
  ExternalLink,
  Building2,
  IdCard,
  RotateCw,
  ArrowUpRight,
  UserCheck,
} from 'lucide-react';
import {
  EasyBuyActivityLog,
  EasyBuyStaffMember,
  EasyBuyStaffRole,
  EASYBUY_BRANCH_OPTIONS,
  EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE,
  EASYBUY_PERMISSION_CATALOG,
  EASYBUY_ROLE_META,
  generateEasyBuyPersonalCode,
} from '../../lib/easyBuyStaffTypes';
import {
  adminFetchEasyBuyStaffList,
  claimEasyBuyPortalBootstrap,
  ebAddStaff,
  ebConvertDemoStaffToReal,
  ebDeleteStaff,
  ebImpersonateDemoStaff,
  ebRegenerateStaffCode,
  ebResetStaffPassword,
  ebUpdateStaff,
  fetchEasyBuyBootstrapStatus,
  loginEasyBuyStaff,
} from '../../lib/easyBuyStaffApi';
import { loginStaffWithCredentials } from '../../lib/staffManagement';
import { EasyBuyStaffIdCardModal } from '../easybuy/staff/EasyBuyStaffIdCardModal';
import { useApp } from '../../context/AppContext';
import { replaceBrowserPath } from '../../utils/authGuard';

interface EasyBuyStaffManagementPanelProps {
  callerRole: string;
  onNotify?: (msg: string) => void;
  onOpenStaffLogin?: () => void;
}

const ALL_EASYBUY_ROLES = Object.keys(EASYBUY_ROLE_META) as EasyBuyStaffRole[];

function formatRelativeLoginTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts) || ts <= 0) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr${diffHr === 1 ? '' : 's'} ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
  return new Date(ts).toLocaleDateString();
}

function generateClientStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#';
  const arr = new Uint8Array(10);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  let out = 'EB-';
  for (let i = 0; i < arr.length; i++) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read photo file'));
    reader.readAsDataURL(file);
  });
}

export const EasyBuyStaffManagementPanel: React.FC<EasyBuyStaffManagementPanelProps> = ({
  onNotify,
  onOpenStaffLogin,
}) => {
  const { navigateTo } = useApp();
  const [staffList, setStaffList] = useState<EasyBuyStaffMember[]>([]);
  const [activityLogs, setActivityLogs] = useState<EasyBuyActivityLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  // Unlock inline state
  const [unlockMode, setUnlockMode] = useState<'ceo' | 'admin'>('ceo');
  const [unlockCode, setUnlockCode] = useState('');
  const [unlockEmail, setUnlockEmail] = useState('ceo@easybuy.com');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [logStaffFilter, setLogStaffFilter] = useState<string>('all');
  const [logCodeSearch, setLogCodeSearch] = useState<string>('');

  // Add / Edit Modal
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<EasyBuyStaffMember | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [personalCode, setPersonalCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [photo, setPhoto] = useState('');
  const [role, setRole] = useState<EasyBuyStaffRole>('easybuy_loans');
  const [salary, setSalary] = useState('100000');
  const [commissionNote, setCommissionNote] = useState('');
  const [branch, setBranch] = useState<string>('Jos Main');
  const [status, setStatus] = useState<'active' | 'suspended'>('active');
  const [permissions, setPermissions] = useState<string[]>([
    ...EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE.easybuy_loans,
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [regeneratingCode, setRegeneratingCode] = useState(false);

  // Action Modals & States
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openingDemoId, setOpeningDemoId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<EasyBuyStaffMember | null>(null);
  const [confirmConvertReal, setConfirmConvertReal] = useState<EasyBuyStaffMember | null>(null);
  const [convertingReal, setConvertingReal] = useState(false);
  const [idCardStaff, setIdCardStaff] = useState<EasyBuyStaffMember | null>(null);
  const [resetResult, setResetResult] = useState<{
    staff: EasyBuyStaffMember;
    password: string;
  } | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    staff: EasyBuyStaffMember;
    password: string;
  } | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    const res = await adminFetchEasyBuyStaffList();
    if (res.requiresAuth) {
      setNeedsAuth(true);
      const boot = await fetchEasyBuyBootstrapStatus();
      setNeedsBootstrap(boot.needsBootstrap);
      setIsLoading(false);
      return;
    }
    setNeedsAuth(false);
    if (res.success) {
      setStaffList(res.items);
      setActivityLogs(res.activityLogs);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(label);
      window.setTimeout(() => setCopiedText(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBootstrapUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    if (setupPassword.trim().length < 6) {
      setUnlockError('Choose a password of at least 6 characters.');
      return;
    }
    setUnlockBusy(true);
    const res = await claimEasyBuyPortalBootstrap(setupPassword.trim());
    setUnlockBusy(false);
    if (!res.success) {
      setUnlockError(res.message || 'Initial setup failed.');
      return;
    }
    setSetupPassword('');
    onNotify?.('EasyBuy Staff Portal initialized and unlocked.');
    await loadData();
  };

  const handleUnlockLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    setUnlockBusy(true);
    if (unlockMode === 'ceo') {
      const res = await loginEasyBuyStaff(
        unlockCode.trim().toUpperCase(),
        unlockEmail.trim(),
        unlockPassword.trim()
      );
      setUnlockBusy(false);
      if (!res.success) {
        setUnlockError(res.message || 'Invalid EasyBuy CEO credentials.');
        return;
      }
      if (res.staff?.role !== 'easybuy_ceo') {
        setUnlockError('Only EasyBuy CEO or Main Super Admin can manage EasyBuy staff.');
        return;
      }
    } else {
      const res = await loginStaffWithCredentials(unlockEmail.trim(), unlockPassword.trim());
      setUnlockBusy(false);
      if (!res.success) {
        setUnlockError(res.error || 'Invalid Super Admin credentials.');
        return;
      }
    }
    setUnlockPassword('');
    onNotify?.('Authenticated for EasyBuy Staff Management.');
    await loadData();
  };

  const computeNextSeqNum = useCallback(() => {
    let maxNum = staffList.length;
    for (const s of staffList) {
      const m = String(s.staffCode || '').match(/(\d+)$/);
      if (m && m[1]) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    return maxNum + 1;
  }, [staffList]);

  const generateUniqueCodeForForm = useCallback(
    (targetRole: EasyBuyStaffRole, seqOverride?: number) => {
      const existingCodes = staffList.map((s) => s.personalCode || '');
      const seq = seqOverride ?? computeNextSeqNum();
      return generateEasyBuyPersonalCode(targetRole, seq, existingCodes);
    },
    [staffList, computeNextSeqNum]
  );

  const openAddModal = () => {
    setEditingStaff(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setPhoto('');
    setRole('easybuy_loans');
    setPersonalCode(generateUniqueCodeForForm('easybuy_loans'));
    setSalary('100000');
    setCommissionNote('');
    setBranch('Jos Main');
    setStatus('active');
    setPermissions([...EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE.easybuy_loans]);
    setFormError(null);
    setShowStaffModal(true);
  };

  const openEditModal = (member: EasyBuyStaffMember) => {
    setEditingStaff(member);
    setFullName(member.name);
    setPhone(member.phone || '');
    setEmail(member.email);
    setPersonalCode(member.personalCode || member.staffCode);
    setPassword('');
    setShowPassword(false);
    setPhoto(member.photo || '');
    setRole(member.role);
    setSalary(String(member.salary ?? 0));
    setCommissionNote(member.commissionNote || '');
    setBranch(member.branch || 'Jos Main');
    setStatus(member.status);
    setPermissions(
      Array.isArray(member.permissions) && member.permissions.length > 0
        ? [...member.permissions]
        : [...(EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE[member.role] || [])]
    );
    setFormError(null);
    setShowStaffModal(true);
  };

  const handleRoleSelect = (nextRole: EasyBuyStaffRole) => {
    setRole(nextRole);
    setPermissions([...(EASYBUY_DEFAULT_PERMISSIONS_BY_ROLE[nextRole] || [])]);
    if (!editingStaff) {
      setPersonalCode(generateUniqueCodeForForm(nextRole));
      if (nextRole === 'easybuy_agent') {
        setSalary('60000');
        setCommissionNote('₦500 per completed EasyBuy');
      } else if (nextRole === 'easybuy_delivery') {
        setSalary('70000');
        setCommissionNote('₦500 per delivery');
      } else if (nextRole === 'easybuy_collection') {
        setSalary('80000');
        setCommissionNote('Recovery commission');
      } else if (nextRole === 'easybuy_manager') {
        setSalary('150000');
        setCommissionNote('');
      } else if (nextRole === 'easybuy_finance') {
        setSalary('120000');
        setCommissionNote('');
      } else if (nextRole === 'easybuy_products') {
        setSalary('110000');
        setCommissionNote('');
      } else if (nextRole === 'easybuy_warehouse') {
        setSalary('75000');
        setCommissionNote('');
      } else if (nextRole === 'easybuy_support') {
        setSalary('80000');
        setCommissionNote('');
      } else {
        setSalary('100000');
        setCommissionNote('');
      }
    }
  };

  const handleRegenerateCodeInEdit = async () => {
    if (!editingStaff) return;
    setFormError(null);
    setRegeneratingCode(true);
    const res = await ebRegenerateStaffCode(editingStaff.id);
    setRegeneratingCode(false);
    if (!res.success || !res.data?.personalCode) {
      setFormError(res.message || 'Failed to regenerate Staff Code.');
      return;
    }
    setPersonalCode(res.data.personalCode);
    if (res.data.staff) {
      setEditingStaff(res.data.staff);
    }
    onNotify?.(
      res.message ||
        `Regenerated Staff Code: ${res.data.personalCode}. Old code stopped working immediately.`
    );
    await loadData();
  };

  const handleOpenDemoAccount = async (member: EasyBuyStaffMember) => {
    if (!member.is_demo || member.staff_type !== 'demo') {
      onNotify?.('Cannot impersonate real staff');
      return;
    }
    setOpeningDemoId(member.id);
    const res = await ebImpersonateDemoStaff(member.id);
    setOpeningDemoId(null);
    if (!res.success || !res.staff) {
      onNotify?.(res.message || 'Could not open DEMO staff account.');
      return;
    }
    setIdCardStaff(null);
    const targetRoute = res.dashboardRoute || EASYBUY_ROLE_META[res.staff.role]?.route || '/easybuy-ceo';
    replaceBrowserPath(targetRoute);
    navigateTo(res.staff.role);
  };

  const handleConfirmConvertToReal = async () => {
    if (!confirmConvertReal) return;
    setConvertingReal(true);
    const res = await ebConvertDemoStaffToReal(confirmConvertReal.id);
    setConvertingReal(false);
    if (!res.success) {
      onNotify?.(res.message || 'Could not convert staff account.');
      return;
    }
    const targetName = confirmConvertReal.name;
    setConfirmConvertReal(null);
    if (editingStaff?.id === confirmConvertReal.id) {
      setShowStaffModal(false);
      setEditingStaff(null);
    }
    if (idCardStaff?.id === confirmConvertReal.id && res.data?.staff) {
      setIdCardStaff(res.data.staff);
    }
    onNotify?.(
      res.message || `${targetName} converted to Real Staff. Open button removed permanently.`
    );
    await loadData();
  };

  const togglePermission = (key: string) => {
    setPermissions((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedCode = personalCode.trim().toUpperCase();
    if (!fullName.trim() || !phone.trim() || !email.trim()) {
      setFormError('Full Name, Phone, and Email are required.');
      return;
    }
    if (!normalizedCode) {
      setFormError('Staff Code is required. Click Auto-Generate or enter a unique Code.');
      return;
    }

    const isDuplicateCode = staffList.some(
      (s) =>
        s.id !== editingStaff?.id &&
        (s.personalCode || '').trim().toUpperCase() === normalizedCode
    );
    if (isDuplicateCode) {
      setFormError('Code already exists, choose another');
      return;
    }

    if (!editingStaff && password.trim().length < 6) {
      setFormError('Password must be at least 6 characters (use Generate Password).');
      return;
    }

    setSaving(true);
    if (editingStaff) {
      const res = await ebUpdateStaff(editingStaff.id, {
        name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim().toLowerCase(),
        personalCode: normalizedCode,
        role,
        salary: Math.max(0, Math.round(Number(salary) || 0)),
        commissionNote: commissionNote.trim(),
        branch,
        photo,
        status,
        permissions,
        ...(password.trim().length >= 6 ? { newPassword: password.trim() } : {}),
      });
      setSaving(false);
      if (!res.success) {
        setFormError(res.message || 'Failed to update EasyBuy staff.');
        return;
      }
      setShowStaffModal(false);
      onNotify?.('EasyBuy Staff Updated Successfully');
      await loadData();
    } else {
      const chosenPassword = password.trim();
      const res = await ebAddStaff({
        name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim().toLowerCase(),
        personalCode: normalizedCode,
        password: chosenPassword,
        role,
        salary: Math.max(0, Math.round(Number(salary) || 0)),
        commissionNote: commissionNote.trim(),
        branch,
        photo,
        status,
        permissions,
      });
      setSaving(false);
      if (!res.success) {
        setFormError(res.message || 'Failed to add EasyBuy staff.');
        return;
      }
      setShowStaffModal(false);
      onNotify?.('EasyBuy Staff Added Successfully');
      if (res.data?.staff) {
        setCreatedResult({ staff: res.data.staff, password: chosenPassword });
      }
      await loadData();
    }
  };

  const handleToggleSuspend = async (member: EasyBuyStaffMember) => {
    const nextStatus = member.status === 'active' ? 'suspended' : 'active';
    setBusyId(`sus_${member.id}`);
    const res = await ebUpdateStaff(member.id, { status: nextStatus });
    setBusyId(null);
    onNotify?.(
      res.success
        ? nextStatus === 'suspended'
          ? `${member.name} suspended — login blocked.`
          : `${member.name} reactivated.`
        : res.message || 'Status update failed.'
    );
    if (res.success) await loadData();
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setBusyId(`del_${confirmDelete.id}`);
    const res = await ebDeleteStaff(confirmDelete.id);
    setBusyId(null);
    setConfirmDelete(null);
    onNotify?.(res.message || (res.success ? 'EasyBuy staff deleted.' : 'Delete failed.'));
    if (res.success) await loadData();
  };

  const handleResetPassword = async (member: EasyBuyStaffMember) => {
    setBusyId(`pwd_${member.id}`);
    const res = await ebResetStaffPassword(member.id);
    setBusyId(null);
    if (!res.success || !res.data?.generatedPassword) {
      onNotify?.(res.message || 'Failed to reset password.');
      return;
    }
    setResetResult({
      staff: res.data.staff || member,
      password: res.data.generatedPassword,
    });
    onNotify?.(`New password generated for ${member.name}.`);
    await loadData();
  };

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffList.filter((s) => {
      if (roleFilter !== 'all' && s.role !== roleFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.staffCode.toLowerCase().includes(q) ||
        (s.personalCode || '').toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (EASYBUY_ROLE_META[s.role]?.title || '').toLowerCase().includes(q)
      );
    });
  }, [staffList, searchQuery, roleFilter, statusFilter]);

  const filteredLogs = useMemo(() => {
    const codeQ = logCodeSearch.trim().toLowerCase();
    return activityLogs.filter((l) => {
      if (logStaffFilter !== 'all' && l.staffId !== logStaffFilter && l.staffCode !== logStaffFilter) {
        return false;
      }
      if (!codeQ) return true;
      return (
        (l.personalCode || '').toLowerCase().includes(codeQ) ||
        (l.staffCode || '').toLowerCase().includes(codeQ) ||
        (l.staffName || '').toLowerCase().includes(codeQ) ||
        (l.action || '').toLowerCase().includes(codeQ) ||
        (l.details || '').toLowerCase().includes(codeQ)
      );
    });
  }, [activityLogs, logStaffFilter, logCodeSearch]);

  const activeCount = staffList.filter((s) => s.status === 'active').length;
  const suspendedCount = staffList.filter((s) => s.status === 'suspended').length;
  const onlineCount = staffList.filter((s) => s.isOnline).length;

  const isCommissionRole =
    role === 'easybuy_agent' || role === 'easybuy_collection' || role === 'easybuy_delivery';

  // Inline Unlock View when Admin hasn't established a server Bearer session yet
  if (needsAuth) {
    return (
      <div className="max-w-lg mx-auto bg-slate-900/95 border border-purple-500/40 rounded-3xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-600/20 border border-purple-500/40 flex items-center justify-center">
            <Lock className="w-6 h-6 text-purple-400" />
          </div>
          <div>
            <h2 className="text-base font-black text-white">
              Unlock EasyBuy Staff Management
            </h2>
            <p className="text-xs text-slate-400">
              Collection: <span className="font-mono text-purple-300">easybuy_staffs</span> (Strictly
              isolated from Naznet Market Staffs)
            </p>
          </div>
        </div>

        {needsBootstrap ? (
          <form onSubmit={handleBootstrapUnlock} className="space-y-3">
            <div className="p-3 rounded-2xl bg-amber-950/30 border border-amber-500/40 text-xs text-amber-200">
              One-time setup: Set the initial EasyBuy CEO password (STAFF-EB-001) to activate the
              EasyBuy Staff directory.
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                Initial EasyBuy CEO Password *
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            {unlockError && <p className="text-xs text-rose-400 font-bold">{unlockError}</p>}
            <button
              type="submit"
              disabled={unlockBusy}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
            >
              {unlockBusy ? 'Initializing...' : 'Initialize & Unlock EasyBuy Staffs'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleUnlockLogin} className="space-y-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setUnlockMode('ceo');
                  setUnlockEmail('ceo@easybuy.com');
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-black cursor-pointer ${
                  unlockMode === 'ceo'
                    ? 'bg-purple-600 text-white'
                    : 'bg-slate-950 text-slate-400 border border-slate-800'
                }`}
              >
                EasyBuy CEO Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnlockMode('admin');
                  setUnlockEmail('');
                }}
                className={`flex-1 py-2 rounded-xl text-xs font-black cursor-pointer ${
                  unlockMode === 'admin'
                    ? 'bg-purple-600 text-white'
                    : 'bg-slate-950 text-slate-400 border border-slate-800'
                }`}
              >
                Super Admin Login
              </button>
            </div>
            {unlockMode === 'ceo' && (
              <input
                type="text"
                required
                value={unlockCode}
                onChange={(e) => setUnlockCode(e.target.value.toUpperCase())}
                placeholder="CEO Staff Code (e.g. EB-CEO-001-4821)"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-emerald-300 uppercase"
              />
            )}
            <input
              type="text"
              required
              value={unlockEmail}
              onChange={(e) => setUnlockEmail(e.target.value)}
              placeholder={
                unlockMode === 'ceo'
                  ? 'CEO Email (ceo@easybuy.com)'
                  : 'Super Admin Phone or Staff Code'
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
            <input
              type="password"
              required
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              placeholder="Password"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
            {unlockError && <p className="text-xs text-rose-400 font-bold">{unlockError}</p>}
            <button
              type="submit"
              disabled={unlockBusy}
              className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black cursor-pointer"
            >
              {unlockBusy ? 'Verifying...' : 'Unlock EasyBuy Staff Management'}
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center shrink-0 shadow-lg">
            <Users className="w-6 h-6 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-black text-white">EasyBuy Staff Management</h2>
              <span className="text-[10px] font-mono bg-purple-950 text-purple-300 border border-purple-700/50 px-2 py-0.5 rounded-md">
                collection: easybuy_staffs
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Dedicated EasyBuy staff accounts &amp; permissions — completely separated from Naznet
              Market Staff Management.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {onOpenStaffLogin && (
            <button
              type="button"
              onClick={onOpenStaffLogin}
              className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-purple-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>EasyBuy Staff Login</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>+ Add EasyBuy Staff</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[11px] font-bold text-slate-400">Total EasyBuy Staff</span>
          <p className="text-2xl font-black text-white mt-1">{staffList.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
          <span className="text-[11px] font-bold text-emerald-300">Active Accounts</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">{activeCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-rose-500/40">
          <span className="text-[11px] font-bold text-rose-300">Suspended</span>
          <p className="text-2xl font-black text-rose-400 mt-1">{suspendedCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-purple-500/40">
          <span className="text-[11px] font-bold text-purple-300">Online Now (5 min)</span>
          <p className="text-2xl font-black text-purple-300 mt-1">{onlineCount}</p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 flex flex-col md:flex-row items-stretch md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Name / Phone / UID / Code (e.g. EB-FIN-003)..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-semibold"
        >
          <option value="all">All Roles (12 EasyBuy Roles)</option>
          {ALL_EASYBUY_ROLES.map((r) => (
            <option key={r} value={r}>
              {EASYBUY_ROLE_META[r].title}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'suspended')}
          className="bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-semibold"
        >
          <option value="all">All Status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Staff List Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-purple-400" />
            <span className="text-xs font-bold">Loading EasyBuy staff directory...</span>
          </div>
        ) : filteredStaff.length === 0 ? (
          <div className="py-14 text-center text-xs text-slate-400">
            No EasyBuy staff matched your filter. Click <strong>+ Add EasyBuy Staff</strong> to
            create one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-950/80 text-[11px] text-slate-400 border-b border-slate-800">
                  <th className="py-3 px-4">Photo</th>
                  <th className="py-3 px-3">Name</th>
                  <th className="py-3 px-3">UID</th>
                  <th className="py-3 px-3">Code</th>
                  <th className="py-3 px-3">Role (EasyBuy)</th>
                  <th className="py-3 px-3">Phone</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Last Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredStaff.map((member) => {
                  const meta = EASYBUY_ROLE_META[member.role];
                  const isSuspended = member.status === 'suspended';
                  const pCode = member.personalCode || member.staffCode;
                  return (
                    <tr
                      key={member.id}
                      className={`hover:bg-slate-800/40 transition ${
                        isSuspended ? 'bg-rose-950/15' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="relative w-9 h-9">
                          {member.photo ? (
                            <img
                              src={member.photo}
                              alt={member.name}
                              className="w-9 h-9 rounded-full object-cover border border-purple-500/40"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-purple-600/25 border border-purple-500/40 flex items-center justify-center text-xs font-black text-purple-200">
                              {member.name.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          {member.isOnline && (
                            <span
                              title="Online in last 5 mins"
                              className="w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-slate-900 absolute -bottom-0.5 -right-0.5"
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-white">{member.name}</span>
                          {member.is_demo && member.staff_type === 'demo' && (
                            <span
                              title="Demo / Test Account — Super Admin can open directly"
                              className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-400/50 text-[9px] font-black uppercase tracking-wider"
                            >
                              DEMO
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {member.email} • {member.branch || 'Jos Main'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-mono font-bold text-purple-300 bg-purple-950/60 border border-purple-700/40 px-2 py-0.5 rounded-md whitespace-nowrap">
                          {member.staffCode}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => handleCopy(pCode, `code_${member.id}`)}
                          title="Click to copy Staff Code"
                          className="font-mono font-black text-emerald-300 bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/40 px-2 py-0.5 rounded-md whitespace-nowrap inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{pCode}</span>
                          {copiedText === `code_${member.id}` ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3 opacity-60" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-100">{meta?.shortTitle || member.role}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          ₦{Number(member.salary || 0).toLocaleString('en-NG')}/mo
                          {member.commissionNote ? ` • ${member.commissionNote}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-300">{member.phone || '-'}</td>
                      <td className="py-3 px-3">
                        {isSuspended ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" /> Suspended
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-black">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Active
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-300">
                        {formatRelativeLoginTime(member.lastLoginAt || member.lastActiveAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {member.is_demo && member.staff_type === 'demo' && (
                            <button
                              type="button"
                              disabled={openingDemoId === member.id || isSuspended}
                              onClick={() => handleOpenDemoAccount(member)}
                              title={
                                isSuspended
                                  ? 'Activate this DEMO account first before opening'
                                  : `Open ${member.name}'s DEMO dashboard directly`
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer shadow-sm shadow-emerald-950/50"
                            >
                              {openingDemoId === member.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              )}
                              <span>Open</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setIdCardStaff(member)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-black text-[11px] font-black inline-flex items-center gap-1 cursor-pointer"
                          >
                            <IdCard className="w-3 h-3" /> View ID Card
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(member)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-purple-600 text-slate-200 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                          {member.role !== 'easybuy_ceo' && (
                            <button
                              type="button"
                              disabled={busyId === `sus_${member.id}`}
                              onClick={() => handleToggleSuspend(member)}
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                                isSuspended
                                  ? 'bg-emerald-700/80 hover:bg-emerald-600 text-white'
                                  : 'bg-amber-600/25 hover:bg-amber-600 text-amber-200 hover:text-white'
                              }`}
                            >
                              {isSuspended ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" /> Activate
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3 h-3" /> Suspend
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === `pwd_${member.id}`}
                            onClick={() => handleResetPassword(member)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600 text-indigo-200 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" /> Reset Password
                          </button>
                          {member.role !== 'easybuy_ceo' && (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(member)}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" /> Delete
                            </button>
                          )}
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

      {/* Bottom Section: EasyBuy Staff Activity Log */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-purple-400" />
            <div>
              <h3 className="text-sm font-black text-white">EasyBuy Staff Activity Log</h3>
              <p className="text-[11px] text-slate-400">
                Real-time audit log of all EasyBuy staff actions (isolated from Market logs).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logCodeSearch}
                onChange={(e) => setLogCodeSearch(e.target.value)}
                placeholder="Search by Code (e.g. EB-FIN-003)..."
                className="bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 w-56 focus:outline-none focus:border-purple-500"
              />
            </div>
            <select
              value={logStaffFilter}
              onChange={(e) => setLogStaffFilter(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white font-semibold"
            >
              <option value="all">Filter by Staff: All ({activityLogs.length})</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.personalCode || s.staffCode})
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">
            No EasyBuy staff activity recorded yet for this filter.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-80 overflow-y-auto scrollbar-none">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="text-[11px] text-slate-400 border-b border-slate-800">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Staff Code</th>
                  <th className="py-2 pr-3">Staff Name</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredLogs.slice(0, 80).map((log) => (
                  <tr key={log.id} className="text-slate-200">
                    <td className="py-2.5 pr-3 text-[11px] text-slate-400 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="font-mono font-bold text-emerald-300 bg-emerald-950/50 border border-emerald-700/40 px-2 py-0.5 rounded">
                        {log.personalCode || log.staffCode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-white whitespace-nowrap">
                      {log.staffName}
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-300 whitespace-nowrap">
                      {EASYBUY_ROLE_META[log.role]?.shortTitle || log.role}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-purple-950/70 text-purple-200 border border-purple-700/40 text-[10px] font-black">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-300">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit EasyBuy Staff Modal */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveStaff}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-950 border border-purple-500/40 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  <span>
                    {editingStaff
                      ? `Edit EasyBuy Staff — ${editingStaff.staffCode}`
                      : 'Add New EasyBuy Staff'}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  Saved strictly to <span className="font-mono text-purple-300">easybuy_staffs</span>{' '}
                  • EasyBuy roles only (no Naznet Market access).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!editingStaff && (
              <>
                <input type="hidden" name="is_demo" value="false" />
                <input type="hidden" name="staff_type" value="real" />
              </>
            )}

            {/* Photo Upload + Basic Info */}
            <div className="flex items-center gap-4 p-3 rounded-2xl bg-slate-900/70 border border-slate-800">
              {photo ? (
                <img
                  src={photo}
                  alt="Staff preview"
                  className="w-14 h-14 rounded-2xl object-cover border border-purple-500"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-purple-950/60 border border-purple-500/30 flex items-center justify-center text-sm font-black text-purple-300">
                  {fullName ? fullName.slice(0, 2).toUpperCase() : 'EB'}
                </div>
              )}
              <div className="flex-1">
                <p className="text-xs font-bold text-white">Staff Photo (Optional)</p>
                <p className="text-[11px] text-slate-400">Upload JPG/PNG profile image</p>
              </div>
              <label className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const dataUrl = await readFileAsDataUrl(file);
                      setPhoto(dataUrl);
                    }
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Full Name *
                </label>
                <input
                  required
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Musa Ibrahim"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Phone *</label>
                <input
                  required
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 08031234567"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Email * (For /easybuy-staff-login)
                </label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@easybuy.naznet.ng"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  {editingStaff ? 'New Password (Leave blank to keep)' : 'Password *'}
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required={!editingStaff}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingStaff ? 'Optional new password' : 'Min 6 chars'}
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-3 pr-9 py-2.5 text-xs text-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPassword(generateClientStrongPassword());
                      setShowPassword(true);
                    }}
                    className="px-2.5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-black whitespace-nowrap cursor-pointer"
                  >
                    Generate
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  EasyBuy Role * (EasyBuy Roles Only)
                </label>
                <select
                  value={role}
                  onChange={(e) => handleRoleSelect(e.target.value as EasyBuyStaffRole)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white font-semibold"
                >
                  {ALL_EASYBUY_ROLES.map((r, i) => (
                    <option key={r} value={r}>
                      {i + 1}. {EASYBUY_ROLE_META[r].title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 p-3.5 rounded-2xl bg-emerald-950/20 border border-emerald-500/40 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-[11px] font-black text-emerald-300">
                    Unique Staff Code * (Required for /easybuy-staff-login)
                  </label>
                  <span className="text-[10px] text-slate-400 font-mono">
                    Format: EB-[ROLE]-[NUM]-[4 DIGITS]
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    required
                    type="text"
                    value={personalCode}
                    onChange={(e) => setPersonalCode(e.target.value.toUpperCase())}
                    placeholder="e.g. EB-ORD-015-4821"
                    className="flex-1 min-w-[200px] bg-slate-950 border border-emerald-500/50 rounded-xl px-3.5 py-2.5 text-xs font-mono font-black text-emerald-300 uppercase tracking-wider"
                  />
                  {editingStaff ? (
                    <button
                      type="button"
                      disabled={regeneratingCode}
                      onClick={handleRegenerateCodeInEdit}
                      className="px-3 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <RotateCw className={`w-3.5 h-3.5 ${regeneratingCode ? 'animate-spin' : ''}`} />
                      <span>{regeneratingCode ? 'Regenerating...' : 'Regenerate Code'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPersonalCode(generateUniqueCodeForForm(role))}
                      className="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Auto-Generate</span>
                    </button>
                  )}
                </div>
                {editingStaff && (
                  <p className="text-[10px] text-amber-200">
                    Regenerating immediately disables the old Staff Code and logs out any session using it.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Branch / Office
                </label>
                <div className="relative">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <select
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-8 pr-3 py-2.5 text-xs text-white font-semibold"
                  >
                    {EASYBUY_BRANCH_OPTIONS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Monthly Salary (₦) *
                </label>
                <input
                  required
                  type="number"
                  min={0}
                  value={salary}
                  onChange={(e) => setSalary(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Commission {isCommissionRole ? '(Recommended for this role)' : '(Optional)'}
                </label>
                <input
                  type="text"
                  value={commissionNote}
                  onChange={(e) => setCommissionNote(e.target.value)}
                  placeholder="e.g. ₦500 per completed EasyBuy / delivery"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
              </div>
            </div>

            {/* Status Toggle */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-bold text-slate-300">Account Status:</span>
              <button
                type="button"
                onClick={() => setStatus('active')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                  status === 'active'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 text-slate-400 border border-slate-800'
                }`}
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => setStatus('suspended')}
                className={`px-3 py-1.5 rounded-xl text-xs font-black cursor-pointer ${
                  status === 'suspended'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900 text-slate-400 border border-slate-800'
                }`}
              >
                Suspended
              </button>
            </div>

            {/* Granular EasyBuy Permissions */}
            <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-purple-400" />
                  <span>EasyBuy Permissions (Auto-filled by Role — Tick/Untick to Customize)</span>
                </span>
                <span className="text-[10px] font-mono text-purple-300">
                  Route: {EASYBUY_ROLE_META[role].route}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {EASYBUY_PERMISSION_CATALOG.map((perm) => {
                  const checked = permissions.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      className={`flex items-center gap-2 p-2 rounded-xl border text-[11px] cursor-pointer transition ${
                        checked
                          ? 'bg-purple-950/50 border-purple-500/60 text-white font-bold'
                          : 'bg-slate-950 border-slate-800 text-slate-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePermission(perm.key)}
                        className="accent-purple-500 rounded"
                      />
                      <span className="truncate">{perm.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Convert DEMO Account to Real Staff (Only shown when editing an existing DEMO account) */}
            {editingStaff && editingStaff.is_demo && editingStaff.staff_type === 'demo' && (
              <div className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4" />
                    <span>DEMO / Test Account</span>
                  </p>
                  <p className="text-[11px] text-slate-300">
                    When a real staff member takes over this role, convert this account to Real Staff
                    to permanently remove the DEMO badge and disable the Open button.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmConvertReal(editingStaff)}
                  className="px-3.5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Convert to Real Staff
                </button>
              </div>
            )}

            {formError && (
              <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500 text-xs font-bold text-rose-200">
                {formError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{editingStaff ? 'Save Changes' : 'Save Staff'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Newly Created Staff Credentials Modal */}
      {createdResult && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-950 border border-emerald-500/60 rounded-3xl p-6 space-y-4 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-600/20 border border-emerald-500 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            </div>
            <h3 className="text-base font-black text-white">EasyBuy Staff Added Successfully</h3>
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 text-left text-xs space-y-1.5">
              <p>
                <span className="text-slate-400">Name:</span>{' '}
                <strong className="text-white">{createdResult.staff.name}</strong>
              </p>
              <p>
                <span className="text-slate-400">UID:</span>{' '}
                <strong className="font-mono text-purple-300">
                  {createdResult.staff.staffCode}
                </strong>
              </p>
              <p>
                <span className="text-slate-400">Staff Code:</span>{' '}
                <strong className="font-mono text-emerald-300 text-sm">
                  {createdResult.staff.personalCode}
                </strong>
              </p>
              <p>
                <span className="text-slate-400">Role:</span>{' '}
                <strong className="text-emerald-300">
                  {EASYBUY_ROLE_META[createdResult.staff.role]?.title}
                </strong>
              </p>
              <p>
                <span className="text-slate-400">Login URL:</span>{' '}
                <strong className="font-mono text-amber-300">/easybuy-staff-login</strong>
              </p>
              <p>
                <span className="text-slate-400">Email:</span>{' '}
                <strong className="font-mono text-white">{createdResult.staff.email}</strong>
              </p>
              <p>
                <span className="text-slate-400">Password:</span>{' '}
                <strong className="font-mono text-emerald-300">{createdResult.password}</strong>
              </p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleCopy(
                    `EasyBuy Staff Login\nURL: /easybuy-staff-login\nStaff Code: ${createdResult.staff.personalCode}\nUID: ${createdResult.staff.staffCode}\nEmail: ${createdResult.staff.email}\nPassword: ${createdResult.password}`,
                    'created'
                  )
                }
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedText === 'created' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedText === 'created' ? 'Copied!' : 'Copy Login Details'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const st = createdResult.staff;
                  setCreatedResult(null);
                  setIdCardStaff(st);
                }}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black inline-flex items-center gap-1 cursor-pointer"
              >
                <IdCard className="w-3.5 h-3.5" />
                <span>ID Card</span>
              </button>
              <button
                type="button"
                onClick={() => setCreatedResult(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Result Modal */}
      {resetResult && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-950 border border-indigo-500/60 rounded-3xl p-6 space-y-4 text-center">
            <KeyRound className="w-10 h-10 mx-auto text-indigo-400" />
            <h3 className="text-base font-black text-white">New Password Generated</h3>
            <p className="text-xs text-slate-300">
              Send this new password to <strong>{resetResult.staff.name}</strong> (
              <span className="font-mono text-purple-300">{resetResult.staff.staffCode}</span>) to
              sign in at <span className="font-mono text-amber-300">/easybuy-staff-login</span>:
            </p>
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-indigo-500/40 font-mono text-lg font-black text-emerald-300 tracking-wider">
              {resetResult.password}
            </div>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(resetResult.password, 'reset')}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedText === 'reset' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedText === 'reset' ? 'Copied!' : 'Copy Password'}</span>
              </button>
              <button
                type="button"
                onClick={() => setResetResult(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-950 border border-rose-500/60 rounded-3xl p-6 space-y-4 text-center">
            <ShieldAlert className="w-10 h-10 mx-auto text-rose-400" />
            <h3 className="text-base font-black text-white">Are you sure?</h3>
            <p className="text-xs text-slate-300">
              Permanently remove <strong>{confirmDelete.name}</strong> (
              <span className="font-mono text-purple-300">{confirmDelete.staffCode}</span>) from{' '}
              <span className="font-mono">easybuy_staffs</span>? They will immediately lose access.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === `del_${confirmDelete.id}`}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
              >
                Delete Staff
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Confirm Convert DEMO -> Real Staff Modal */}
      {confirmConvertReal && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-950 border border-amber-500/70 rounded-3xl p-6 space-y-4 text-center shadow-2xl">
            <UserCheck className="w-10 h-10 mx-auto text-amber-400" />
            <h3 className="text-base font-black text-white">Convert to Real Staff?</h3>
            <p className="text-xs text-slate-200 leading-relaxed">
              Once converted to Real, Open will disappear forever. Continue?
            </p>
            <p className="text-[11px] text-amber-300 font-semibold">
              {confirmConvertReal.name} ({confirmConvertReal.personalCode || confirmConvertReal.staffCode})
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={convertingReal}
                onClick={() => setConfirmConvertReal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={convertingReal}
                onClick={handleConfirmConvertToReal}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {convertingReal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Continue</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Staff ID Card Modal */}
      {idCardStaff && (
        <EasyBuyStaffIdCardModal
          staff={idCardStaff}
          onClose={() => setIdCardStaff(null)}
          onOpenDemoAccount={
            idCardStaff.is_demo && idCardStaff.staff_type === 'demo'
              ? handleOpenDemoAccount
              : undefined
          }
          openingDemo={openingDemoId === idCardStaff.id}
        />
      )}
    </div>
  );
};
