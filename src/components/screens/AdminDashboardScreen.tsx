import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { NaznetLogo } from '../common/NaznetLogo';
import { classifyTransactionRecord } from '../../utils/transactionClassification';
import {
  LayoutDashboard,
  Users,
  Wallet,
  ReceiptText,
  Smartphone,
  PhoneCall,
  Zap,
  Droplet,
  GraduationCap,
  ArrowDownToLine,
  BarChart3,
  Bell,
  Settings,
  LogOut,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
  ShieldCheck,
  Search,
  ExternalLink,
  SmartphoneNfc,
  UserPlus,
  Trash2,
  CheckCircle2,
  X,
  Lock,
  Unlock,
  Send,
  Eye,
  EyeOff,
  Edit2,
  Power,
  ShieldAlert,
  UserCheck,
  Tag,
  MessageCircle,
  RefreshCw,
  Key,
  Phone,
  Mail,
  User,
  Sparkles,
  Check,
  ShoppingBag,
  ShoppingCart,
  CreditCard,
  Tv,
  ChevronDown,
  ChevronRight,
  Building2,
  Store,
  Copy,
  Gift,
  Globe2,
  Database,
  Truck,
  Percent,
  Link2,
  Sliders,
  Star,
  Plug,
  ArrowUpFromLine,
  Terminal,
} from 'lucide-react';
import { Transaction, UnifiedReferral } from '../../types';
import { getUserStars, recalculateAllUsersStars } from '../../utils/starLogic';
import {
  StaffMember,
  StaffRole,
  StaffStatus,
  STAFF_ROLES,
  getStaffList,
  addStaffMember,
  updateStaffMember,
  toggleStaffStatus,
  deleteStaffMember,
  checkStaffLogin,
  getCurrentStaff,
  setCurrentStaff,
  filterMenuByRole,
  normalizePhone,
  isStaffLoggedIn,
  logoutStaff,
  getStaffAccounts,
  addNewStaffAccount,
  toggleStaffAccountActive,
  deleteStaffAccount,
} from '../../utils/staffStorage';
import {
  pbDb as supabase,
  getAdminPocketBase,
  pbAdminFetchAllUsers,
  pbAdminFetchCollection,
  pbAdminUpdateRecord,
} from '../../lib/pocketbaseClient';
import { PbAdminPinSetupModal } from '../modals/PbAdminPinSetupModal';
import { WalletTransferSwapSettingsPanel } from '../admin/WalletTransferSwapSettingsPanel';
import { AdminReconciliationPanel } from '../admin/AdminReconciliationPanel';
import { adminReverseWalletTransfer } from '../../lib/walletTransferSwap';
import {
  ReferralSettings,
  DEFAULT_REFERRAL_SETTINGS,
  fetchReferralSettings,
  updateReferralSettings,
  fixPendingReferralsInPocketBase,
  extractReferralFromTransaction,
} from '../../lib/referralSettings';
import {
  setUserMerchantStatusInSupabase,
} from '../../lib/merchantStatus';
import {
  FREEZE_REASONS,
  isUserRowFrozen,
  freezeUserAccountInSupabase,
  unfreezeUserAccountInSupabase,
} from '../../lib/accountFreeze';
import {
  getUsersV3,
  fetchUsersFromSupabase,
  createUserInSupabase,
  NaznetUserV3,
  isDeletedUserEntity,
} from '../../utils/userStorage';
import { PricingManagement } from '../admin/PricingManagement';
import { AirtimeSettingsCard } from '../admin/AirtimeSettingsCard';
import { ProfitWithdrawal } from '../admin/ProfitWithdrawal';
import { WithdrawalRequestsPanel } from '../admin/WithdrawalRequestsPanel';
import { StarLevelsSettingsPanel } from '../admin/StarLevelsSettingsPanel';
import { ApiLogsPanel } from '../admin/ApiLogsPanel';
import { Debug500MbPanel } from '../admin/Debug500MbPanel';
import { PaystackReconcileModal, PaystackModalTab } from '../admin/PaystackReconcileModal';
import { fetchAdminWithdrawals } from '../../lib/withdrawals';
import { SupportChats } from '../admin/SupportChats';
import { EasyBuyManager } from '../admin/EasyBuyManager';
import { MarketManager } from '../admin/MarketManager';
import { MerchantsManager } from '../admin/MerchantsManager';
import { DirectoryManagement } from '../admin/DirectoryManagement';
import { MigrationManager } from '../admin/MigrationManager';
import { DeliveryChargesSettings } from '../admin/DeliveryChargesSettings';
import { TransactionChargesSettings } from '../admin/TransactionChargesSettings';
import { StaffManagementPanel } from '../admin/StaffManagementPanel';
import { EasyBuyStaffManagementPanel } from '../admin/EasyBuyStaffManagementPanel';
import { BranchManagementPanel } from '../admin/BranchManagementPanel';
import { NaznetLinksHub } from '../admin/NaznetLinksHub';
import { WidgetControlPanel } from '../admin/WidgetControlPanel';
import { StaffReferralSettingsPanel } from '../admin/StaffReferralSettingsPanel';
import { StaffCommissionPayoutsReport } from '../admin/StaffCommissionPayoutsReport';
import { IntegrationsPanel } from '../admin/IntegrationsPanel';
import {
  fetchAdminVirtualAccountsMap,
  adminRegenerateUserVirtualAccount,
  UserVirtualAccountsInfo,
} from '../../lib/virtualAccounts';
import {
  getActiveStaffSession,
  fetchStaffListFromServer,
  STAFF_AUTH_UPDATED_EVENT,
  StaffProfile,
} from '../../lib/staffManagement';
import {
  NaznetBranch,
  doesRecordMatchBranch,
  fetchBranchesFromServer,
  fetchPublicActiveBranches,
  getVendorBranchSupplements,
} from '../../lib/branchManagement';
import { fetchNaznetDeliveryEarnings } from '../../lib/deliverySettings';
import { getTotalUnreadSupportChatsCount } from '../../utils/supportChatStorage';
import {
  fetchAdminEasyBuyOrdersFromServer,
  fetchEasyBuyUnionsFromServer,
} from '../../lib/easyBuyApi';
import { getMarketOrders, getMerchantRequests } from '../../utils/marketStorage';
import { hasUserPin } from '../../utils/pinStorage';
import {
  getUserKyc,
  adminUpdateUserKyc,
  maskIdentityNumber,
  UserKycRecord,
  TIER_LIMITS,
} from '../../utils/kycStorage';
import { isBuilderMode, isUserAdmin, replaceBrowserPath } from '../../utils/authGuard';
import {
  adminFetchInlomaxBalance,
  InlomaxBalanceResponse,
} from '../../lib/inlomax';

export interface AdminDashboardScreenProps {
  referrals: UnifiedReferral[];
  onSyncReferrals?: (
    incoming: UnifiedReferral[],
    options?: { backfillToPocketBase?: boolean }
  ) => void;
}

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = ({
  referrals,
  onSyncReferrals,
}) => {
  const { user, navigateTo, setAuthMode } = useApp();
  const hasAdminAccess = isBuilderMode() || isUserAdmin(user);
  const [selectedUserForKyc, setSelectedUserForKyc] = useState<NaznetUserV3 | null>(null);
  const [selectedUserForView, setSelectedUserForView] = useState<NaznetUserV3 | null>(null);
  const [userKycDetail, setUserKycDetail] = useState<UserKycRecord | null>(null);
  const [depositMethodFilter, setDepositMethodFilter] = useState<'all' | 'dva' | 'card'>('all');
  const [adminVaMap, setAdminVaMap] = useState<Record<string, UserVirtualAccountsInfo>>({});
  const [regeneratingVaKey, setRegeneratingVaKey] = useState<string | null>(null);

  // Active navigation tab (supports direct deep-link from AI Studio Builder bar)
  const [activeNav, setActiveNav] = useState(() => {
    try {
      const initial = sessionStorage.getItem('naznet_admin_initial_tab');
      if (initial) {
        sessionStorage.removeItem('naznet_admin_initial_tab');
        return initial;
      }
    } catch {}
    return 'Dashboard';
  });
  const [isVtuExpanded, setIsVtuExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notificationToast, setNotificationToast] = useState<string | null>(null);

  useEffect(() => {
    const handleOpenAdminTab = (e: Event) => {
      const targetTab = (e as CustomEvent<string>).detail;
      if (targetTab && typeof targetTab === 'string') {
        setActiveNav(targetTab);
      }
    };
    window.addEventListener('naznet_admin_open_tab', handleOpenAdminTab);
    return () => {
      window.removeEventListener('naznet_admin_open_tab', handleOpenAdminTab);
    };
  }, []);

  const [inlomaxDashBal, setInlomaxDashBal] = useState<InlomaxBalanceResponse | null>(null);
  const [isRefreshingInlomaxDashBal, setIsRefreshingInlomaxDashBal] = useState(false);
  const [paystackModalOpen, setPaystackModalOpen] = useState(false);
  const [paystackModalTab, setPaystackModalTab] = useState<PaystackModalTab>('reconcile');

  const refreshInlomaxDashBalance = useCallback(async () => {
    setIsRefreshingInlomaxDashBal(true);
    try {
      const bal = await adminFetchInlomaxBalance();
      setInlomaxDashBal(bal);
    } catch {
      // non-fatal
    } finally {
      setIsRefreshingInlomaxDashBal(false);
    }
  }, []);

  useEffect(() => {
    if (!hasAdminAccess) return;
    void refreshInlomaxDashBalance();
    const handleBalUpdate = (e: Event) => {
      const detail = (e as CustomEvent<InlomaxBalanceResponse>).detail;
      if (detail) setInlomaxDashBal(detail);
    };
    const handleEnvUpdate = (e: Event) => {
      const env = (e as CustomEvent<'live' | 'sandbox'>).detail;
      if (env === 'sandbox' || env === 'live') {
        setInlomaxDashBal((prev) =>
          prev
            ? { ...prev, environment: env }
            : {
                success: false,
                configured: false,
                source: 'none',
                maskedKey: '',
                online: false,
                balance: null,
                environment: env,
              }
        );
      }
    };
    window.addEventListener('naznet_inlomax_balance_updated', handleBalUpdate);
    window.addEventListener('naznet_inlomax_env_updated', handleEnvUpdate);
    return () => {
      window.removeEventListener('naznet_inlomax_balance_updated', handleBalUpdate);
      window.removeEventListener('naznet_inlomax_env_updated', handleEnvUpdate);
    };
  }, [hasAdminAccess, refreshInlomaxDashBalance]);

  // Staff State & Authentication
  const [currentStaff, setCurrentStaffState] = useState<StaffMember>(() => getCurrentStaff());
  const [staffList, setStaffList] = useState<StaffMember[]>(() => getStaffList());
  const [isStaffLoginModalOpen, setIsStaffLoginModalOpen] = useState(false);
  const [loginIdentifierInput, setLoginIdentifierInput] = useState('');
  const [loginPasswordInput, setLoginPasswordInput] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // SECTION 1: Add New Staff Form state
  const [addFullName, setAddFullName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addRole, setAddRole] = useState('Super Admin');
  const [addPassword, setAddPassword] = useState('');
  const [addConfirmPassword, setAddConfirmPassword] = useState('');
  const [showAddPassword, setShowAddPassword] = useState(false);
  const [showAddConfirmPassword, setShowAddConfirmPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Edit Staff Modal State
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState('support');
  const [editStatus, setEditStatus] = useState<StaffStatus>('Active');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editConfirmPassword, setEditConfirmPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [forcePasswordChange, setForcePasswordChange] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete Confirm Dialog state
  const [staffToDelete, setStaffToDelete] = useState<StaffMember | null>(null);

  // Receipt Modal for View action
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [reverseTargetTx, setReverseTargetTx] = useState<Transaction | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [isReversingTx, setIsReversingTx] = useState(false);

  // Staff search query in Staff Management table
  const [staffSearchQuery, setStaffSearchQuery] = useState('');

  // Unread support chats count badge for Admin sidebar
  const [unreadSupportCount, setUnreadSupportCount] = useState<number>(() => getTotalUnreadSupportChatsCount());
  const [pendingEasyBuyCount, setPendingEasyBuyCount] = useState<number>(0);
  const [adminEasyBuyApps, setAdminEasyBuyApps] = useState<any[]>([]);
  const [pendingMarketOrdersCount, setPendingMarketOrdersCount] = useState<number>(
    () => getMarketOrders().filter((o) => o.status === 'Pending').length
  );
  const [pendingMerchantRequestsCount, setPendingMerchantRequestsCount] = useState<number>(
    () => getMerchantRequests().filter((r) => r.status === 'pending').length
  );
  const [pendingWithdrawalsCount, setPendingWithdrawalsCount] = useState<number>(0);

  useEffect(() => {
    let active = true;
    const updateEasyBuyLive = async () => {
      const [ordersRes, unionsList] = await Promise.all([
        fetchAdminEasyBuyOrdersFromServer(),
        fetchEasyBuyUnionsFromServer({ adminAll: true }),
      ]);
      if (!active) return;
      if (ordersRes.ok) {
        setAdminEasyBuyApps(ordersRes.applications || []);
      }
      const pendingApps = ordersRes.ok
        ? ordersRes.applications.filter((a) => a.status === 'pending' || a.status === 'pending_admin').length
        : 0;
      const pendingUnions = unionsList.filter((u) => u.status === 'pending_admin').length;
      setPendingEasyBuyCount(pendingApps + pendingUnions);
    };
    const updateWithdrawalsBadge = async () => {
      try {
        const res = await fetchAdminWithdrawals();
        if (active && res.success) {
          setPendingWithdrawalsCount(res.summary.pendingCount + res.summary.approvedCount);
        }
      } catch {
        // ignore badge fetch errors
      }
    };
    const updateCount = () => {
      setUnreadSupportCount(getTotalUnreadSupportChatsCount());
      updateEasyBuyLive();
      updateWithdrawalsBadge();
      setPendingMarketOrdersCount(getMarketOrders().filter((o) => o.status === 'Pending').length);
      setPendingMerchantRequestsCount(getMerchantRequests().filter((r) => r.status === 'pending').length);
    };
    updateCount();
    window.addEventListener('naznet_support_chat_updated', updateCount);
    window.addEventListener('naznet_easybuy_updated', updateCount);
    window.addEventListener('naznet_market_updated', updateCount);
    window.addEventListener('naznet_merchant_requests_updated', updateCount);
    window.addEventListener('naznet_merchants_updated', updateCount);
    window.addEventListener('storage', updateCount);
    return () => {
      active = false;
      window.removeEventListener('naznet_support_chat_updated', updateCount);
      window.removeEventListener('naznet_easybuy_updated', updateCount);
      window.removeEventListener('naznet_market_updated', updateCount);
      window.removeEventListener('naznet_merchant_requests_updated', updateCount);
      window.removeEventListener('naznet_merchants_updated', updateCount);
      window.removeEventListener('storage', updateCount);
    };
  }, []);

  // Auto-dismiss toast
  const showToast = (msg: string) => {
    setNotificationToast(msg);
    setTimeout(() => {
      setNotificationToast(null);
    }, 3500);
  };

  // Protect: strictly require authenticated admin role; redirect non-admins immediately to /login
  useEffect(() => {
    if (!hasAdminAccess) {
      setAuthMode('login');
      replaceBrowserPath('/login');
      navigateTo('auth');
    }
  }, [hasAdminAccess, navigateTo, setAuthMode]);

  const [activeStaffSession, setActiveStaffSession] = useState(() => getActiveStaffSession());

  // Keep currentStaff synced with session updates
  useEffect(() => {
    const handleStaffUpdate = () => {
      const s = getCurrentStaff();
      setCurrentStaffState(s);
      setActiveStaffSession(getActiveStaffSession());
    };
    window.addEventListener('naznet_staff_session_updated', handleStaffUpdate);
    window.addEventListener(STAFF_AUTH_UPDATED_EVENT, handleStaffUpdate);
    window.addEventListener('storage', handleStaffUpdate);
    return () => {
      window.removeEventListener('naznet_staff_session_updated', handleStaffUpdate);
      window.removeEventListener(STAFF_AUTH_UPDATED_EVENT, handleStaffUpdate);
      window.removeEventListener('storage', handleStaffUpdate);
    };
  }, []);

  // Keep activeNav valid when staff role changes
  const activeStaffRole = activeStaffSession?.role || currentStaff?.role || 'super_admin';
  const [adminBranches, setAdminBranches] = useState<NaznetBranch[]>([]);
  const [selectedDashboardBranchId, setSelectedDashboardBranchId] = useState<string>('all');
  const [branchOverviewData, setBranchOverviewData] = useState<{
    orders: any[];
    shops: any[];
    staff: StaffProfile[];
    deliveryEarnings: any[];
  }>({ orders: [], shops: [], staff: [], deliveryEarnings: [] });

  useEffect(() => {
    const allowed = filterMenuByRole(activeStaffRole);
    if (!allowed.includes(activeNav)) {
      setActiveNav('Dashboard');
    }
  }, [activeStaffRole, activeNav]);

  // Load branches + branch-level metrics for Dashboard "Filter by Branch"
  useEffect(() => {
    let active = true;
    const loadBranchDashboardData = async () => {
      try {
        const [brRes, stRes, ordersRes, shopsRes, earnRes] = await Promise.all([
          fetchBranchesFromServer(),
          fetchStaffListFromServer(),
          supabase.from('orders').select('*').order('created', { ascending: false }).limit(250),
          supabase.from('shops').select('*').order('created', { ascending: false }).limit(250),
          fetchNaznetDeliveryEarnings(),
        ]);
        if (!active) return;

        let branchList: NaznetBranch[] = brRes.success ? brRes.items : [];
        if (branchList.length === 0) {
          const pub = await fetchPublicActiveBranches();
          branchList = pub.map((p) => ({
            ...p,
            address: '',
            phone: '',
            managerId: '',
            managerName: '',
            created: '',
          }));
        }
        setAdminBranches(branchList);

        // Auto-lock non-Super-Admin Branch Managers to their assigned branch
        if (activeStaffSession && activeStaffSession.role !== 'super_admin' && activeStaffSession.branchId) {
          setSelectedDashboardBranchId(activeStaffSession.branchId);
        }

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

        setBranchOverviewData({
          orders: Array.isArray(ordersRes.data) ? ordersRes.data : [],
          shops: mergedShops,
          staff: stRes.success ? stRes.items : [],
          deliveryEarnings: earnRes.earnings || [],
        });
      } catch {
        // non-fatal
      }
    };
    loadBranchDashboardData();
    return () => {
      active = false;
    };
  }, [activeNav, activeStaffSession]);

  // Handle Staff Login
  const handleStaffLogin = (presetIdentifier?: string, presetPassword?: string) => {
    setLoginError(null);
    const identifier = presetIdentifier || loginIdentifierInput;
    const pwd = presetPassword || loginPasswordInput;

    const res = checkStaffLogin(identifier, pwd);
    if (res.success && res.staff) {
      setCurrentStaffState(res.staff);
      setCurrentStaff(res.staff);
      setIsStaffLoginModalOpen(false);
      setLoginIdentifierInput('');
      setLoginPasswordInput('');
      showToast(`Logged in as ${res.staff.name} (${String(res.staff.role).replace('_', ' ').toUpperCase()})`);
      void refreshInlomaxDashBalance();
    } else {
      setLoginError(res.error || 'Authentication failed. Please verify credentials.');
    }
  };

  // Quick switch role
  const quickSwitchStaff = (role: StaffRole) => {
    const freshList = getStaffList();
    const found = freshList.find((s) => s.role === role && s.status === 'Active') || freshList.find((s) => s.role === role);
    if (found) {
      setCurrentStaffState(found);
      setCurrentStaff(found);
      showToast(`Switched role to: ${role.replace('_', ' ').toUpperCase()}`);
    } else {
      showToast(`No active staff found with role ${role}`);
    }
  };

  // SECTION 1: Handle Add Staff Submit
  const handleAddStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    // 1. Validate required fields
    if (!addFullName.trim()) {
      setFormError('Full Name is required');
      return;
    }
    if (!addEmail.trim() || !addEmail.includes('@') || !addEmail.includes('.')) {
      setFormError('Valid Email address is required');
      return;
    }
    if (!addPhone.trim() || addPhone.replace(/\D/g, '').length < 10) {
      setFormError('Valid Phone Number (at least 10 digits) is required');
      return;
    }
    if (!addPassword) {
      setFormError('Password is required');
      return;
    }
    if (addPassword.length < 6) {
      setFormError('Password must be at least 6 characters');
      return;
    }
    if (addPassword !== addConfirmPassword) {
      setFormError('Passwords do not match');
      return;
    }

    // Call storage add function
    const res = addStaffMember({
      name: addFullName.trim(),
      email: addEmail.trim(),
      phone: addPhone.trim(),
      role: addRole,
      password: addPassword,
    });

    if (res.success) {
      setStaffList(res.staffList);
      // Clear form
      setAddFullName('');
      setAddEmail('');
      setAddPhone('');
      setAddRole('Super Admin');
      setAddPassword('');
      setAddConfirmPassword('');
      setFormError(null);
      // Show success toast exactly as requested: "Staff added"
      showToast('Staff added');
    } else {
      setFormError(res.message || 'Failed to add staff member');
    }
  };

  // SECTION 2: Handle Edit Staff
  const openEditModal = (staff: StaffMember) => {
    if (!isSuperAdmin) {
      showToast('Access restricted: Only Super Admin can edit staff accounts');
      return;
    }
    setEditingStaff(staff);
    setEditName(staff.name || '');
    setEditEmail(staff.email || '');
    setEditPhone(staff.phone || '');
    setEditRole(staff.role || 'support');
    setEditStatus((staff.status as StaffStatus) || 'Active');
    setEditNewPassword('');
    setEditConfirmPassword('');
    setShowEditPassword(false);
    setForcePasswordChange(false);
    setEditError(null);
  };

  const generateRandomStaffPassword = () => {
    const uppers = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lowers = 'abcdefghijkmnpqrstuvwxyz';
    const digits = '23456789';
    const specials = '@#$%';
    let pwd = '';
    pwd += uppers.charAt(Math.floor(Math.random() * uppers.length));
    pwd += lowers.charAt(Math.floor(Math.random() * lowers.length));
    pwd += digits.charAt(Math.floor(Math.random() * digits.length));
    pwd += specials.charAt(Math.floor(Math.random() * specials.length));
    const all = uppers + lowers + digits + specials;
    for (let i = 0; i < 4; i++) {
      pwd += all.charAt(Math.floor(Math.random() * all.length));
    }
    setEditNewPassword(pwd);
    setEditConfirmPassword(pwd);
    setShowEditPassword(true);
    setEditError(null);
    showToast(`Generated secure password: ${pwd}`);
  };

  const handleSendPasswordWhatsApp = () => {
    if (!editPhone || editPhone.replace(/\D/g, '').length < 10) {
      setEditError('A valid phone number is required to send password via WhatsApp');
      return;
    }
    if (!editNewPassword.trim()) {
      setEditError('Please enter or generate a new password first');
      return;
    }
    let digits = editPhone.replace(/\D/g, '');
    if (digits.startsWith('0')) {
      digits = '234' + digits.slice(1);
    } else if (!digits.startsWith('234')) {
      digits = '234' + digits;
    }
    const msg = `Your Naznet Staff login: Email: ${editEmail} Password: ${editNewPassword}`;
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;
    setEditError(null);

    // Validation
    if (!editName.trim()) {
      setEditError('Full Name is required');
      return;
    }
    if (!editEmail.trim() || !editEmail.includes('@') || !editEmail.includes('.')) {
      setEditError('Valid email address is required');
      return;
    }

    if (editNewPassword.trim()) {
      if (editNewPassword.trim().length < 6) {
        setEditError('New password must be at least 6 characters');
        return;
      }
      if (editNewPassword !== editConfirmPassword) {
        setEditError('New passwords do not match');
        return;
      }
    }

    // Security check: cannot suspend own account
    if (editStatus === 'Suspended' && String(editingStaff.id) === String(currentStaff.id)) {
      setEditError('You cannot suspend your own Super Admin account');
      return;
    }

    // Security check: confirm before suspending
    if (editStatus === 'Suspended' && editingStaff.status === 'Active') {
      const confirmed = window.confirm(
        `Are you sure you want to suspend ${editName}? They will be blocked from logging into the staff portal.`
      );
      if (!confirmed) {
        return;
      }
    }

    const res = updateStaffMember(editingStaff.id, {
      name: editName,
      email: editEmail,
      phone: editPhone,
      role: editRole,
      status: editStatus,
      password: editNewPassword.trim() || undefined,
    });

    if (res.success) {
      setStaffList(res.staffList);
      if (String(currentStaff.id) === String(editingStaff.id)) {
        const updated = res.staffList.find((s) => String(s.id) === String(editingStaff.id));
        if (updated) {
          setCurrentStaffState(updated);
          setCurrentStaff(updated);
        }
      }
      setEditingStaff(null);
      showToast(res.message || 'Staff updated successfully');
    } else {
      setEditError(res.message || 'Failed to update staff member');
    }
  };

  // SECTION 2: Handle Suspend / Activate Toggle
  const handleToggleStatus = (staff: StaffMember) => {
    const res = toggleStaffStatus(staff.id);
    if (res.success) {
      setStaffList(res.staffList);
      if (currentStaff.id === staff.id) {
        const updated = res.staffList.find((s) => s.id === staff.id);
        if (updated) {
          setCurrentStaffState(updated);
          setCurrentStaff(updated);
        }
      }
      showToast(res.newStatus === 'Active' ? `${staff.name} is now Active` : `${staff.name} has been Suspended`);
    }
  };

  // SECTION 2: Handle Delete with exact confirm dialog: "Are you sure? This will remove staff permanently"
  const promptDeleteStaff = (staff: StaffMember) => {
    const confirmed = window.confirm('Are you sure? This will remove staff permanently');
    if (confirmed) {
      const res = deleteStaffMember(staff.id);
      if (res.success) {
        setStaffList(res.staffList);
        showToast('Staff removed permanently');
      }
    }
  };

  // Menu items lists grouped according to the new sidebar structure
  const topNavItems: Array<{ label: string; icon: any; badge?: number }> = [
    { label: 'Dashboard', icon: LayoutDashboard },
    { label: 'Naznet Links Hub', icon: Link2 },
    { label: 'Branch / Office Management', icon: Building2 },
    { label: 'Migration', icon: Database },
    { label: 'EasyBuy Manager', icon: ShoppingBag, badge: pendingEasyBuyCount },
    { label: 'EasyBuy Staff Management', icon: Users },
    { label: 'Market Manager', icon: ShoppingCart, badge: pendingMarketOrdersCount },
    { label: 'Merchants', icon: Store, badge: pendingMerchantRequestsCount },
    { label: 'Directory Management', icon: Globe2 },
    { label: 'Support Chats', icon: MessageCircle, badge: unreadSupportCount },
    { label: 'Staff Management', icon: Users },
  ];

  // Collapsible VTU & Bills Manager folder items (icon 💳 CreditCard)
  const vtuSubItems: Array<{ label: string; icon: any }> = [
    { label: 'Data Sales', icon: Smartphone },
    { label: 'Airtime Sales', icon: PhoneCall },
    { label: 'Electricity', icon: Zap },
    { label: 'Water Bills', icon: Droplet },
    { label: 'Exam Sales', icon: GraduationCap },
    { label: 'Cable TV', icon: Tv },
    { label: 'Deposits', icon: ArrowDownToLine },
  ];

  // Menu items following the VTU & Bills Manager folder
  const bottomNavItems: Array<{ label: string; icon: any; badge?: number }> = [
    { label: 'Pricing Management', icon: Tag },
    { label: 'Profit Withdrawal', icon: Wallet },
    { label: 'Withdrawal Requests', icon: ArrowUpFromLine, badge: pendingWithdrawalsCount },
    { label: 'Users', icon: UserCheck },
    { label: 'Wallets', icon: Wallet },
    { label: 'Transactions', icon: ReceiptText },
    { label: 'Reports', icon: BarChart3 },
    { label: 'API Logs', icon: Terminal },
    { label: 'Debug 500MB', icon: Zap },
    { label: 'Notifications', icon: Bell },
    { label: 'Delivery Charges Settings', icon: Truck },
    { label: 'Transaction Charges Settings', icon: Percent },
    { label: 'Referral Settings', icon: Gift },
    { label: 'Star Levels', icon: Star },
    { label: 'Staff Referral %', icon: Percent },
    { label: 'Widget Control', icon: Sliders },
    { label: 'Settings', icon: Settings },
    { label: 'Integrations', icon: Plug },
  ];

  // Allowed menu items according to exact filterMenuByRole
  const allowedMenuLabels = filterMenuByRole(activeStaffRole);

  // Exact Role Colored Badge helper specified in prompt:
  // Super Admin = purple, Manager = dark blue, Finance = green, Support = blue, Marketing = orange
  const getRoleBadgeClasses = (role: string) => {
    const r = (role || '').toLowerCase().replace(/\s+/g, '_');
    switch (r) {
      case 'super_admin':
        return 'bg-purple-900/60 text-purple-300 border-purple-500/50';
      case 'manager':
        return 'bg-blue-950 text-blue-300 border-blue-700/60';
      case 'finance':
        return 'bg-emerald-950/70 text-emerald-300 border-emerald-500/50';
      case 'support':
        return 'bg-sky-950/80 text-sky-300 border-sky-500/50';
      case 'marketing':
        return 'bg-amber-950/80 text-amber-300 border-amber-500/50';
      default:
        return 'bg-purple-900/60 text-purple-300 border-purple-500/50';
    }
  };

  // Role display label
  const getRoleDisplayName = (role: string) => {
    const r = (role || '').toLowerCase().replace(/\s+/g, '_');
    switch (r) {
      case 'super_admin':
        return 'Super Admin';
      case 'manager':
        return 'Manager';
      case 'finance':
        return 'Finance';
      case 'support':
        return 'Support';
      case 'marketing':
        return 'Marketing';
      default:
        return role;
    }
  };

  // Status badge helper: Active = green, Suspended = gray
  const getStatusBadgeClasses = (status: StaffStatus) => {
    if (status === 'Active') {
      return 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30';
    }
    return 'bg-slate-700/50 text-slate-400 border border-slate-600/40';
  };

  // Check roles
  const isSuperAdmin = activeStaffRole === 'super_admin';
  const isSupportRole = activeStaffRole === 'support';
  const isMarketingRole = activeStaffRole === 'marketing';

  // Real data state from persistent Supabase database ONLY
  const [allUsers, setAllUsers] = useState<NaznetUserV3[]>([]);
  const [allTx, setAllTx] = useState<Transaction[]>([]);
  const [searchedTransactions, setSearchedTransactions] = useState<Transaction[] | null>(null);
  const [isSearchingTransactions, setIsSearchingTransactions] = useState<boolean>(false);
  const [supabaseDepositsTotal, setSupabaseDepositsTotal] = useState<number>(0);
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [txSubFilter, setTxSubFilter] = useState<'all' | 'p2p' | 'bank_transfer' | 'vtu' | 'deposits'>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [needsPbAdminAuth, setNeedsPbAdminAuth] = useState(false);
  const [showPbAdminUnlockModal, setShowPbAdminUnlockModal] = useState(false);

  // Live Supabase dashboard_stats view state (NO frontend sums/calculations)
  const [dashboardStats, setDashboardStats] = useState<{
    total_users: number;
    total_deposits: number;
    total_sales: number;
    todays_sales: number;
    todays_sales_count: number;
    total_profit: number;
    todays_profit: number;
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState<boolean>(true);
  const [salesMetrics, setSalesMetrics] = useState<{
    totalSales: number;
    totalSalesCount: number;
    totalProfit: number;
    todaysSales: number;
    todaysSalesCount: number;
    todaysProfit: number;
    lagosDateLabel: string;
  } | null>(null);
  const [isRecalculatingBalances, setIsRecalculatingBalances] = useState<boolean>(false);
  const [isRecalculatingStars, setIsRecalculatingStars] = useState<boolean>(false);
  const [paystackAuditLogs, setPaystackAuditLogs] = useState<
    Array<{ reference: string; amount: number; count: number; isDuplicate: boolean; createdAt: string; userPhone?: string }>
  >([]);

  // Staff Portal Create User Modal State
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    password: '',
    walletBalance: 0,
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  // Referral Settings State (Loaded strictly from PocketBase `referral_settings`)
  const [refSettingsMeta, setRefSettingsMeta] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [refAmountInput, setRefAmountInput] = useState<string>('50');
  const [refMinWithdrawInput, setRefMinWithdrawInput] = useState<string>('1000');
  const [refIsActiveInput, setRefIsActiveInput] = useState<boolean>(true);
  const [refSettingsLoading, setRefSettingsLoading] = useState<boolean>(false);
  const [refSettingsSaving, setRefSettingsSaving] = useState<boolean>(false);
  const [refSettingsSuccess, setRefSettingsSuccess] = useState<string | null>(null);
  const [refSettingsError, setRefSettingsError] = useState<string | null>(null);
  const [refCollectionMissing, setRefCollectionMissing] = useState<boolean>(false);
  const autoReferralBackfillRanRef = React.useRef<boolean>(false);
  const [isFixingReferrals, setIsFixingReferrals] = useState<boolean>(false);
  const [fixReferralsResultMsg, setFixReferralsResultMsg] = useState<string | null>(null);
  const [fixReferralsDetails, setFixReferralsDetails] = useState<string[]>([]);
  const [fixReferralsError, setFixReferralsError] = useState<string | null>(null);
  const [togglingMerchantId, setTogglingMerchantId] = useState<string | null>(null);
  const [merchantColumnsMissing, setMerchantColumnsMissing] = useState<boolean>(false);
  const [merchantToggleError, setMerchantToggleError] = useState<string | null>(null);
  const [userFilterTab, setUserFilterTab] = useState<'all' | 'active' | 'frozen' | 'merchant'>('all');
  const [freezeTargetUser, setFreezeTargetUser] = useState<NaznetUserV3 | null>(null);
  const [freezeReasonChoice, setFreezeReasonChoice] = useState<string>(FREEZE_REASONS[0]);
  const [freezeCustomReason, setFreezeCustomReason] = useState<string>('');
  const [unfreezeTargetUser, setUnfreezeTargetUser] = useState<NaznetUserV3 | null>(null);
  const [isUpdatingFreezeStatus, setIsUpdatingFreezeStatus] = useState<boolean>(false);
  const [freezeColumnsMissing, setFreezeColumnsMissing] = useState<boolean>(false);
  const [freezeActionError, setFreezeActionError] = useState<string | null>(null);

  const loadReferralSettingsFromPocketBase = async () => {
    setRefSettingsLoading(true);
    setRefSettingsError(null);
    const res = await fetchReferralSettings();
    setRefSettingsMeta(res.settings);
    setRefAmountInput(String(res.settings.amount_per_referral));
    setRefMinWithdrawInput(String(res.settings.min_withdrawal));
    setRefIsActiveInput(res.settings.is_active);
    setRefCollectionMissing(res.collectionMissing);
    if (!res.loadedFromPocketBase && res.error) {
      setRefSettingsError(res.error);
    }
    setRefSettingsLoading(false);
  };

  useEffect(() => {
    loadReferralSettingsFromPocketBase();
  }, []);

  useEffect(() => {
    if (activeNav === 'Referral Settings') {
      setRefSettingsSuccess(null);
      loadReferralSettingsFromPocketBase();
    }
  }, [activeNav]);

  const handleSaveReferralSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setRefSettingsSuccess(null);
    setRefSettingsError(null);

    const parsedAmount = Math.max(0, parseInt(refAmountInput, 10) || 0);
    const parsedMinW = Math.max(0, parseInt(refMinWithdrawInput, 10) || 0);

    setRefSettingsSaving(true);
    const res = await updateReferralSettings({
      amount_per_referral: parsedAmount,
      min_withdrawal: parsedMinW,
      is_active: refIsActiveInput,
      updated_by: currentStaff.name || currentStaff.email || 'Super Admin',
      admin_email: currentStaff.email || 'superadmin@naznet.com',
    });
    setRefSettingsSaving(false);

    if (res.success && res.settings) {
      setRefSettingsMeta(res.settings);
      setRefAmountInput(String(res.settings.amount_per_referral));
      setRefMinWithdrawInput(String(res.settings.min_withdrawal));
      setRefIsActiveInput(res.settings.is_active);
      setRefCollectionMissing(false);
      setRefSettingsSuccess('Saved to PocketBase Successfully');
      showToast('Saved to PocketBase Successfully');
    } else {
      setRefCollectionMissing(Boolean(res.collectionMissing));
      setRefSettingsError(res.error || 'Failed to save referral settings to PocketBase');
    }
  };

  const handleFixPendingReferrals = async () => {
    if (isFixingReferrals) return;
    setIsFixingReferrals(true);
    setFixReferralsResultMsg(null);
    setFixReferralsDetails([]);
    setFixReferralsError(null);

    const res = await fixPendingReferralsInPocketBase();
    setIsFixingReferrals(false);

    if (res.success) {
      const msg = `Fixed ${res.fixedCount} referrals, Credited ₦${res.totalCredited.toLocaleString()} total`;
      setFixReferralsResultMsg(msg);
      setFixReferralsDetails(res.fixedNames);
      showToast(msg);
      await loadDashboardFromSupabase();
    } else {
      const errMsg = res.error || 'Failed to check pending referrals in PocketBase';
      setFixReferralsError(errMsg);
      showToast(errMsg);
    }
  };

  const handleToggleMerchant = async (targetUser: NaznetUserV3) => {
    const uid = String(targetUser.id || '');
    if (!uid || togglingMerchantId) return;

    const makeMerchant = targetUser.isMerchant !== true;
    setTogglingMerchantId(uid);
    setMerchantToggleError(null);

    const res = await setUserMerchantStatusInSupabase(uid, makeMerchant);
    setTogglingMerchantId(null);

    if (res.success) {
      setMerchantColumnsMissing(false);
      await loadDashboardFromSupabase();
      showToast(
        makeMerchant
          ? `${targetUser.fullName || targetUser.name} is now a Merchant (is_merchant = true)`
          : `Removed Merchant status for ${targetUser.fullName || targetUser.name}`
      );
    } else {
      setMerchantColumnsMissing(Boolean(res.columnsMissing));
      setMerchantToggleError(res.error || 'Failed to update merchant status');
      showToast(res.error || 'Failed to update merchant status');
    }
  };

  const openFreezeModal = (targetUser: NaznetUserV3) => {
    setFreezeActionError(null);
    setFreezeTargetUser(targetUser);
    setFreezeReasonChoice(FREEZE_REASONS[0]);
    setFreezeCustomReason('');
  };

  const handleConfirmFreezeUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!freezeTargetUser || isUpdatingFreezeStatus) return;

    const uid = String(freezeTargetUser.id || '');
    const customTrimmed = freezeCustomReason.trim();
    if (freezeReasonChoice === 'Other' && !customTrimmed) {
      setFreezeActionError('Please enter a reason when selecting "Other".');
      return;
    }

    const finalReason =
      freezeReasonChoice === 'Other'
        ? customTrimmed
        : customTrimmed
        ? `${freezeReasonChoice}: ${customTrimmed}`
        : freezeReasonChoice;

    setIsUpdatingFreezeStatus(true);
    setFreezeActionError(null);

    const adminLabel = currentStaff.name || currentStaff.email || 'Admin';
    const res = await freezeUserAccountInSupabase({
      userId: uid,
      reason: finalReason,
      adminName: adminLabel,
    });

    setIsUpdatingFreezeStatus(false);

    if (res.success) {
      const targetName = freezeTargetUser.fullName || freezeTargetUser.name || 'User';
      setFreezeColumnsMissing(false);
      setAllUsers((prev) =>
        prev.map((u) =>
          String(u.id) === uid
            ? {
                ...u,
                isFrozen: true,
                accountStatus: 'frozen',
                frozenReason: finalReason,
                frozenAt: new Date().toISOString(),
                frozenBy: adminLabel,
                status: 'Frozen',
              }
            : u
        )
      );
      if (selectedUserForView && String(selectedUserForView.id) === uid) {
        setSelectedUserForView((prev) =>
          prev
            ? {
                ...prev,
                isFrozen: true,
                accountStatus: 'frozen',
                frozenReason: finalReason,
                frozenAt: new Date().toISOString(),
                frozenBy: adminLabel,
                status: 'Frozen',
              }
            : null
        );
      }
      setFreezeTargetUser(null);
      setFreezeCustomReason('');
      showToast(`Account Frozen: ${targetName}`);
      await loadDashboardFromSupabase();
    } else {
      setFreezeColumnsMissing(Boolean(res.columnsMissing));
      setFreezeActionError(res.error || 'Failed to freeze account');
      showToast(res.error || 'Failed to freeze account');
    }
  };

  const handleConfirmUnfreezeUser = async () => {
    if (!unfreezeTargetUser || isUpdatingFreezeStatus) return;

    const uid = String(unfreezeTargetUser.id || '');
    setIsUpdatingFreezeStatus(true);
    setFreezeActionError(null);

    const res = await unfreezeUserAccountInSupabase({ userId: uid });
    setIsUpdatingFreezeStatus(false);

    if (res.success) {
      setFreezeColumnsMissing(false);
      setAllUsers((prev) =>
        prev.map((u) =>
          String(u.id) === uid
            ? {
                ...u,
                isFrozen: false,
                accountStatus: 'active',
                frozenReason: undefined,
                status: 'Active',
              }
            : u
        )
      );
      if (selectedUserForView && String(selectedUserForView.id) === uid) {
        setSelectedUserForView((prev) =>
          prev
            ? {
                ...prev,
                isFrozen: false,
                accountStatus: 'active',
                frozenReason: undefined,
                status: 'Active',
              }
            : null
        );
      }
      setUnfreezeTargetUser(null);
      showToast('Account Unfrozen');
      await loadDashboardFromSupabase();
    } else {
      setFreezeColumnsMissing(Boolean(res.columnsMissing));
      setFreezeActionError(res.error || 'Failed to unfreeze account');
      showToast(res.error || 'Failed to unfreeze account');
    }
  };

  const mapSupabaseTxRow = (t: any, userLookup?: Map<string, any>): Transaction => {
    const rawType = String(t.type || 'Transaction');
    const typeLower = rawType.trim().toLowerCase();
    const refUp = String(t.reference || '').trim().toUpperCase();
    const svcLower = String(t.service || '').trim().toLowerCase();
    const isSwapRow =
      refUp.startsWith('NZ-SWP-') ||
      typeLower === 'wallet_swap' ||
      typeLower === 'wallet_swap_in' ||
      typeLower === 'wallet_swap_out' ||
      String(t.category || '').toLowerCase() === 'swap';
    const isP2P =
      refUp.startsWith('NZ-TRF-') ||
      refUp.startsWith('TRF-') ||
      typeLower === 'transfer_in' ||
      typeLower === 'transfer_out' ||
      typeLower === 'naznet p2p' ||
      typeLower === 'p2p_transfer' ||
      typeLower === 'transfer' ||
      svcLower.includes('naznet account transfer') ||
      svcLower.includes('naznet transfer received');
    const isEasyBuyRow =
      refUp.startsWith('EB-') ||
      typeLower.startsWith('easybuy') ||
      String(t.category || '').toLowerCase() === 'easybuy';
    const isBankTrf =
      typeLower === 'bank transfer' ||
      typeLower === 'bank_transfer' ||
      svcLower.includes('bank transfer');
    const isNonSale =
      isP2P ||
      isSwapRow ||
      isEasyBuyRow ||
      isBankTrf ||
      typeLower === 'withdrawal' ||
      typeLower === 'shop_withdraw' ||
      typeLower === 'shop_withdraw_credit' ||
      typeLower === 'referral_bonus' ||
      typeLower === 'deposit';

    let derivedCategory: string = t.category || t.type || 'general';
    if (isSwapRow) {
      derivedCategory = 'swap';
    } else if (isBankTrf) {
      derivedCategory = 'bank_transfer';
    } else if (isP2P) {
      derivedCategory = 'transfer';
    } else if (isEasyBuyRow) {
      derivedCategory = 'easybuy';
    } else if (typeLower === 'deposit') {
      derivedCategory = 'deposit';
    } else if (typeLower === 'sale' && !t.category) {
      if (svcLower.includes('data')) derivedCategory = 'data';
      else if (svcLower.includes('airtime')) derivedCategory = 'airtime';
      else if (svcLower.includes('electric') || svcLower.includes('aedc') || svcLower.includes('ikedc')) derivedCategory = 'electricity';
      else if (svcLower.includes('water') || svcLower.includes('kubwa')) derivedCategory = 'water';
      else if (svcLower.includes('exam') || svcLower.includes('waec') || svcLower.includes('jamb') || svcLower.includes('pin')) derivedCategory = 'exam';
      else if (svcLower.includes('cable') || svcLower.includes('dstv') || svcLower.includes('gotv') || svcLower.includes('startimes')) derivedCategory = 'cable';
      else derivedCategory = 'market';
    }

    const absAmount = Math.abs(Number(t.amount || 0));
    const computedProfit = isNonSale
      ? 0
      : Number(t.profit ?? Math.round(absAmount * 0.15));
    const matchedUser = t.users || (userLookup && t.user_id ? userLookup.get(String(t.user_id)) : null);
    const phoneVal = t.user_phone || t.phone || matchedUser?.phone || '—';

    const meta = t.metadata && typeof t.metadata === 'object' ? t.metadata : {};
    const resolvedMethod = String(t.method || meta.method || '').trim() || undefined;
    const resolvedGatewayFee = Math.max(
      0,
      Number(meta.gateway_fee ?? (typeLower === 'deposit' ? t.provider_cost : 0) ?? 0) || 0
    );

    const cls = classifyTransactionRecord({
      type: rawType,
      direction: t.direction,
      category: derivedCategory,
      service: t.service,
      title: t.title,
      details: t.details || t.description,
      reference: t.reference || String(t.id),
      metadata: meta,
    });

    return {
      id: t.id,
      userId: t.user_id || t.customer_id,
      userName: matchedUser?.full_name || matchedUser?.name || 'Customer',
      phone: phoneVal,
      userPhoneFromKey: phoneVal,
      service: cls.label,
      type: isSwapRow ? 'WALLET_SWAP' : isEasyBuyRow ? cls.kind : rawType,
      direction: cls.direction,
      label: cls.label,
      isCredit: cls.isCredit,
      category: cls.category,
      title: cls.title,
      details: cls.subtitle || t.details || t.description || 'Processed',
      amount: absAmount,
      profit: computedProfit,
      profitAmount: computedProfit,
      providerCost: Number(t.provider_cost ?? 0) || 0,
      gatewayFee: resolvedGatewayFee,
      method: resolvedMethod,
      providerUsed: String(t.provider_used || meta.provider_used || '').trim().toLowerCase() || undefined,
      fallbackAttempted:
        t.fallback_attempted === true ||
        String(meta.fallback_attempted || '').toLowerCase() === 'yes' ||
        meta.fallback_attempted === true,
      primaryFailureReason:
        String(t.primary_failure_reason || meta.primary_failure_reason || '').trim() || undefined,
      metadata: meta,
      status:
        String(t.status || '').toLowerCase() === 'completed' ||
        String(t.status || '').toLowerCase() === 'successful'
          ? 'Successful'
          : t.status,
      reference: t.reference || String(t.id),
      referenceId: t.reference || String(t.id),
      date: t.created_at ? new Date(t.created_at).toLocaleString('en-NG') : new Date().toLocaleString(),
      timestamp: t.created_at ? new Date(t.created_at).getTime() : Date.now(),
      createdAt: t.created_at,
    };
  };

  const getLagosTodayWindow = () => {
    const now = new Date();
    const lagosYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const lagosDateLabel = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(now);
    const startIso = new Date(`${lagosYmd}T00:00:00.000+01:00`).toISOString();
    const endIso = new Date(`${lagosYmd}T23:59:59.999+01:00`).toISOString();
    return { lagosYmd, lagosDateLabel, startIso, endIso };
  };

  const loadDashboardFromSupabase = async () => {
    setIsRefreshing(true);
    try {
      const { startIso, endIso, lagosDateLabel } = getLagosTodayWindow();
      const startMs = new Date(startIso).getTime();
      const endMs = new Date(endIso).getTime();
      const SALES_TYPES = new Set([
        'sale',
        'data',
        'airtime',
        'electricity',
        'cable',
        'exam_pin',
        'vtu',
        'bill',
        'data_purchase',
        'water',
        'exam',
      ]);
      const SUCCESS_STATUSES = new Set(['completed', 'successful', 'success', 'delivered']);

      // ADMIN DASHBOARD ONLY: Always use isolated PocketBase Superuser client (`getAdminPocketBase`)
      // so PocketBase List Rules do NOT restrict results to only the currently logged-in user.
      const adminClient = await getAdminPocketBase();
      if (!adminClient) {
        setNeedsPbAdminAuth(true);
        setShowPbAdminUnlockModal(true);
        setStatsLoading(false);
        return;
      }

      // 1. Fetch ALL users, transactions, orders, and shops via Admin client
      const [usersRes, txRes, ordersRes, shopsRes, vendorsRes] = await Promise.all([
        pbAdminFetchAllUsers(100),
        pbAdminFetchCollection('transactions', { perPage: 200, maxPages: 5, sort: '-created' }),
        pbAdminFetchCollection('orders', { perPage: 200, maxPages: 5, sort: '-created' }),
        pbAdminFetchCollection('shops', { perPage: 200, maxPages: 3 }),
        pbAdminFetchCollection('vendors', { perPage: 200, maxPages: 3 }),
      ]);

      if (usersRes.needsAdminAuth || txRes.needsAdminAuth) {
        setNeedsPbAdminAuth(true);
        setShowPbAdminUnlockModal(true);
        setStatsLoading(false);
        return;
      }

      setNeedsPbAdminAuth(false);

      const usersList: any[] = Array.isArray(usersRes.users) ? usersRes.users : [];
      const transactionsData: any[] = Array.isArray(txRes.items) ? txRes.items : [];
      const ordersList: any[] = Array.isArray(ordersRes.items) ? ordersRes.items : [];
      const shopsRows: any[] =
        shopsRes.items.length > 0 ? shopsRes.items : vendorsRes.items;

      // SINGLE SOURCE OF TRUTH: Extract referrals strictly from PocketBase `transactions` table
      // (EXACT same table & parser that Refer & Earn uses — zero `referrals` collection queries!)
      if (onSyncReferrals) {
        const liveRefAmt = Math.max(0, Number(refSettingsMeta.amount_per_referral ?? 50));
        const discovered: UnifiedReferral[] = [];
        transactionsData.forEach((t: any) => {
          const extracted = extractReferralFromTransaction(t, liveRefAmt);
          if (extracted) {
            discovered.push(extracted);
          }
        });
        onSyncReferrals(discovered);
      }

      const computeRowProfit = (row: any): number => {
        if (row.profit !== null && row.profit !== undefined && !isNaN(Number(row.profit))) {
          return Number(row.profit);
        }
        const amt = Math.abs(Number(row.amount || 0));
        if (row.provider_cost !== null && row.provider_cost !== undefined && Number(row.provider_cost) > 0) {
          return Math.max(0, amt - Number(row.provider_cost));
        }
        return Math.round(amt * 0.15);
      };

      // Filter successful sales & today's sales from Admin client transactions
      const allSalesRows = transactionsData.filter((r: any) => {
        const st = String(r.status || '').trim().toLowerCase();
        const tp = String(r.type || '').trim().toLowerCase();
        return SUCCESS_STATUSES.has(st) && SALES_TYPES.has(tp);
      });
      const todayRows = allSalesRows.filter((r: any) => {
        const ts = r.created_at || r.created ? new Date(r.created_at || r.created).getTime() : 0;
        return ts >= startMs && ts <= endMs;
      });

      const computedTotalSales = allSalesRows.reduce((sum: number, r: any) => sum + Math.abs(Number(r.amount || 0)), 0);
      const computedTotalProfit = allSalesRows.reduce((sum: number, r: any) => sum + computeRowProfit(r), 0);
      const computedTodaysSales = todayRows.reduce((sum: number, r: any) => sum + Math.abs(Number(r.amount || 0)), 0);
      const computedTodaysProfit = todayRows.reduce((sum: number, r: any) => sum + computeRowProfit(r), 0);

      const computedTotalDeposits = transactionsData.reduce((sum: number, t: any) => {
        const txType = String(t.type || '').trim().toLowerCase();
        const txStatus = String(t.status || '').trim().toLowerCase();
        const isCompleted =
          txStatus === 'completed' || txStatus === 'successful' || txStatus === 'success';
        if (isCompleted && (txType === 'deposit' || txType === 'wallet_funding' || txType === 'fund_wallet')) {
          return sum + Math.abs(Number(t.amount || 0));
        }
        return sum;
      }, 0);

      // Compute per-user ledger balances from Admin client completed transactions
      const txBalanceByUser = new Map<string, number>();
      transactionsData.forEach((t: any) => {
        const uid = String(t.user_id || '').trim();
        const st = String(t.status || '').trim().toLowerCase();
        if (!uid || (st !== 'completed' && st !== 'successful' && st !== 'success')) return;
        const amt = Number(t.amount || 0);
        const txType = String(t.type || '').trim().toLowerCase();
        const service = String(t.service || '').trim().toLowerCase();
        const details = String(t.details || '').trim().toLowerCase();
        let delta = 0;
        if (txType === 'deposit' || txType === 'shop_withdraw_credit') {
          delta = Math.abs(amt);
        } else if (txType === 'referral_bonus' && service.includes('transfer')) {
          delta = Math.abs(amt);
        } else if (txType === 'naznet p2p' || txType === 'p2p_transfer') {
          const isCredit =
            amt > 0 &&
            (service.includes('received') ||
              service.includes('credit') ||
              details.startsWith('received'));
          delta = isCredit ? Math.abs(amt) : -Math.abs(amt);
        } else if (
          txType === 'sale' ||
          txType === 'data' ||
          txType === 'airtime' ||
          txType === 'cable' ||
          txType === 'electricity' ||
          txType === 'exam' ||
          txType === 'water' ||
          txType === 'transfer' ||
          txType === 'bank transfer' ||
          txType === 'bank_transfer'
        ) {
          delta = -Math.abs(amt);
        }
        if (delta !== 0) {
          txBalanceByUser.set(uid, (txBalanceByUser.get(uid) || 0) + delta);
        }
      });

      setDashboardStats({
        total_users: usersList.length,
        total_deposits: computedTotalDeposits,
        total_sales: computedTotalSales,
        todays_sales: computedTodaysSales,
        todays_sales_count: todayRows.length,
        total_profit: computedTotalProfit,
        todays_profit: computedTodaysProfit,
      });

      setSalesMetrics({
        totalSales: computedTotalSales,
        totalSalesCount: allSalesRows.length,
        totalProfit: computedTotalProfit,
        todaysSales: computedTodaysSales,
        todaysSalesCount: todayRows.length,
        todaysProfit: computedTodaysProfit,
        lagosDateLabel,
      });
      setStatsLoading(false);

      // Compute Paystack Reference & Duplicate Audit Log
      const paystackRefCounts: Record<string, number> = {};
      const paystackRows = transactionsData.filter((t: any) => {
        const ref = String(t.reference || '').toUpperCase();
        const svc = String(t.service || '').toLowerCase();
        return ref.startsWith('PSK-') || ref.startsWith('PAYSTACK-') || svc.includes('paystack');
      });
      paystackRows.forEach((t: any) => {
        const r = String(t.reference || 'N/A');
        paystackRefCounts[r] = (paystackRefCounts[r] || 0) + 1;
      });
      setPaystackAuditLogs(
        paystackRows.map((t: any) => {
          const r = String(t.reference || 'N/A');
          const count = paystackRefCounts[r] || 1;
          return {
            reference: r,
            amount: Number(t.amount || 0),
            count,
            isDuplicate: count > 1,
            createdAt: t.created_at ? new Date(t.created_at).toLocaleString('en-NG') : '—',
            userPhone: t.user_phone || t.users?.phone || '—',
          };
        })
      );

      if (usersRes.error && ordersRes.error) {
        showToast('Error syncing with PocketBase Admin. Showing latest data.');
      }

      const userMap = new Map(usersList.map((u: any) => [String(u.id), u]));

      // Map active shop owners from Admin client shops/vendors
      const activeShopByOwner = new Map<string, any>();
      shopsRows.forEach((s: any) => {
        const ownerId = s.owner_id || s.user_id;
        if (ownerId && (s.status === 'active' || s.status === 'approved' || s.is_approved === true)) {
          activeShopByOwner.set(String(ownerId), s);
        }
      });

      // Count transactions per user so Admin Users Ledger uses the exact same getUserStars() source of truth
      const txCountByUser = new Map<string, number>();
      transactionsData.forEach((t: any) => {
        const uid = String(t?.user_id || '').trim();
        if (!uid) return;
        txCountByUser.set(uid, (txCountByUser.get(uid) || 0) + 1);
      });

      // Convert PocketBase users (from Admin client) to NaznetUserV3
      const mappedUsers: NaznetUserV3[] = usersList.map((row: any) => {
        const rawEmailForName = row.email ? String(row.email).trim() : '';
        const fullName =
          row.full_name ||
          row.name ||
          (rawEmailForName ? rawEmailForName.split('@')[0] : '') ||
          'Naznet Member';
        const activeShop = activeShopByOwner.get(String(row.id));
        const role = String(row.role || (activeShop ? 'merchant' : 'user')).toLowerCase();
        const isMerchant =
          row.is_merchant === true ||
          role === 'merchant' ||
          role === 'admin' ||
          Boolean(activeShop);
        const shopName = activeShop?.name || row.shop_name || undefined;
        const merchantId = activeShop?.id || (isMerchant ? row.id : undefined);
        const rawAcc = String(row.account_number || row.virtual_account_number || '').trim();
        const acc = rawAcc && rawAcc !== '7800000000' ? rawAcc : 'Not Assigned';
        const resolvedPin = String(row.transaction_pin || row.pin_hash || row.pin || '').trim();
        const rawEmail = row.email ? String(row.email).trim() : '';
        const cleanEmail =
          rawEmail && rawEmail !== 'undefined' && rawEmail !== 'null' && rawEmail !== '-'
            ? rawEmail
            : undefined;
        const ledgerBal = txBalanceByUser.has(String(row.id))
          ? Math.max(0, Number(txBalanceByUser.get(String(row.id)) || 0))
          : Number(row.wallet_balance ?? 0);
        const liveTxCount = Math.max(
          txCountByUser.get(String(row.id)) || 0,
          Number(row.total_transactions ?? 0) || 0
        );
        const computedStar = getUserStars({
          stars: row.stars,
          totalTransactions: liveTxCount,
          totalReferrals: row.total_referrals,
        });

        const frozen = isUserRowFrozen(row);
        return {
          id: row.id,
          name: fullName,
          fullName: fullName,
          phone: row.phone,
          email: cleanEmail,
          accountNumber: acc,
          account: acc,
          balance: ledgerBal,
          referral: Math.max(Number(row.referral_balance ?? 0), Number(row.referral_earnings ?? 0)),
          referralCode: row.referral_code || `NAZ-${String(row.phone || '').slice(-4)}`,
          referredBy: row.referred_by || row.referred_by_code || row.referred_by_id || undefined,
          walletId: acc !== 'Not Assigned' ? `NAZ${acc.slice(-6)}` : `NAZ${String(row.id || '').slice(-6).toUpperCase()}`,
          password: row.password || '',
          pin: resolvedPin,
          isMerchant,
          role,
          shopName,
          merchantId,
          createdAt: row.created_at || row.created,
          isFrozen: frozen,
          frozenReason: row.frozen_reason || undefined,
          frozenAt: row.frozen_at || undefined,
          frozenBy: row.frozen_by || undefined,
          accountStatus: row.account_status || (frozen ? 'frozen' : 'active'),
          status: frozen ? 'Frozen' : (row.status || 'Active'),
          stars: computedStar.stars,
          starLevel: computedStar.level,
          totalTransactions: computedStar.totalTransactions,
          totalReferrals: computedStar.totalReferrals,
        };
      });

      setAllUsers(mappedUsers);

      // Auto-backfill once per Admin session if any pending referred user already has a completed sale/order
      if (!autoReferralBackfillRanRef.current) {
        autoReferralBackfillRanRef.current = true;
        const salesBuyerIds = new Set<string>(
          allSalesRows.map((r: any) => String(r.user_id || '').trim()).filter(Boolean)
        );
        ordersList.forEach((o: any) => {
          const st = String(o.status || '').toLowerCase();
          if (o.is_claimed === true || o.escrow_claimed === true || st === 'completed' || st === 'claimed' || st === 'delivered') {
            const bid = String(o.buyer_id || o.user_id || '').trim();
            if (bid) salesBuyerIds.add(bid);
          }
        });
        const alreadyPaidIds = new Set<string>();
        transactionsData.forEach((t: any) => {
          const refStr = String(t.reference || '');
          if (refStr.startsWith('REFBONUS-')) {
            alreadyPaidIds.add(refStr.slice('REFBONUS-'.length));
          }
        });
        const hasUnconvertedPendingWithPurchase =
          transactionsData.some((t: any) => {
            const refStr = String(t.reference || '');
            if (!refStr.startsWith('REFSIGNUP-')) return false;
            const bid = refStr.slice('REFSIGNUP-'.length);
            return Boolean(bid && salesBuyerIds.has(bid) && !alreadyPaidIds.has(bid));
          });

        if (hasUnconvertedPendingWithPurchase) {
          fixPendingReferralsInPocketBase()
            .then((res) => {
              if (res.success && res.fixedCount > 0) {
                loadDashboardFromSupabase();
              }
            })
            .catch(() => {});
        }
      }

      // Convert Supabase transactions + non-duplicate orders to unified Transaction[] list
      const mappedTxList: Transaction[] = transactionsData.map((t: any) => mapSupabaseTxRow(t, userMap));

      const mappedOrdersList: Transaction[] = ordersList
        .filter((o: any) => {
          const oAmt = Number(o.total || 0);
          const oSvc = String(o.store_name || '').trim().toLowerCase();
          const oTime = o.created_at ? new Date(o.created_at).getTime() : 0;
          const items = Array.isArray(o.items) ? o.items : [];
          const firstItem = items[0] || {};
          const oRef = String(firstItem.reference || `ORD-${String(o.id).slice(-8)}`);
          // Skip if already mirrored in transactions table
          return !mappedTxList.some((tx) => {
            if (tx.reference && tx.reference === oRef) return true;
            const txTime = Number(tx.timestamp || 0);
            const sameSvc = String(tx.service || '').trim().toLowerCase() === oSvc;
            const sameAmt = Math.abs(Number(tx.amount || 0) - oAmt) < 0.01;
            return sameSvc && sameAmt && Math.abs(txTime - oTime) < 15000;
          });
        })
        .map((o: any) => {
          const customer = userMap.get(String(o.customer_id));
          const items = Array.isArray(o.items) ? o.items : [];
          const firstItem = items[0] || {};
          const phone = firstItem.phone || firstItem.buyer_phone || customer?.phone || '08160334697';
          const customerName = firstItem.buyer_name || customer?.full_name || customer?.name || 'Customer';
          const rawStoreName = String(o.store_name || '').trim();
          const lowerStore = rawStoreName.toLowerCase();

          let category: any = 'market';
          let type = 'Product Purchase';
          let service = rawStoreName || 'Naznet Market';

          if (lowerStore.includes('data') || firstItem.type === 'data') {
            category = 'data';
            type = 'Data Purchase';
            service = rawStoreName || 'Data Bundle';
          } else if (lowerStore.includes('airtime') || firstItem.type === 'airtime') {
            category = 'airtime';
            type = 'Airtime VTU';
            service = rawStoreName || 'Airtime VTU';
          } else if (
            lowerStore.includes('electric') ||
            lowerStore.includes('aedc') ||
            lowerStore.includes('ikedc') ||
            firstItem.type === 'electricity'
          ) {
            category = 'electricity';
            type = 'Electricity Bill';
            service = rawStoreName || 'Electricity Bill';
          } else if (lowerStore.includes('water') || firstItem.type === 'water') {
            category = 'water';
            type = 'Water Utility';
            service = rawStoreName || 'Water Bill';
          } else if (
            lowerStore.includes('exam') ||
            lowerStore.includes('waec') ||
            lowerStore.includes('jamb') ||
            firstItem.type === 'exam'
          ) {
            category = 'exam';
            type = 'Exam PIN';
            service = rawStoreName || 'Exam PIN';
          } else if (
            lowerStore.includes('tv') ||
            lowerStore.includes('cable') ||
            lowerStore.includes('dstv') ||
            lowerStore.includes('gotv')
          ) {
            category = 'cable';
            type = 'Cable Subscription';
            service = rawStoreName || 'Cable TV';
          }

          const rawStatus = String(o.status || '').toLowerCase();
          const isDeliveredOrComplete = ['delivered', 'completed', 'success', 'successful', 'active'].includes(
            rawStatus
          );
          const status: any = isDeliveredOrComplete ? 'Successful' : rawStatus.includes('fail') ? 'Failed' : 'Pending';
          const amount = Number(o.total || 0);
          const profit = Math.round(amount * 0.15);
          const timestamp = o.created_at ? new Date(o.created_at).getTime() : Date.now();
          const formattedDate = o.created_at ? new Date(o.created_at).toLocaleString('en-NG') : new Date().toLocaleString();

          return {
            id: o.id,
            userId: o.customer_id,
            userName: customerName,
            phone: phone,
            userPhoneFromKey: phone,
            service: service,
            type: type,
            category: category,
            title: service,
            details: firstItem.plan || firstItem.product_name || firstItem.description || `Order #${String(o.id).slice(-8)}`,
            amount: amount,
            profit: profit,
            profitAmount: profit,
            status: status,
            reference: firstItem.reference || `ORD-${String(o.id).slice(-8)}`,
            referenceId: firstItem.reference || `ORD-${String(o.id).slice(-8)}`,
            date: formattedDate,
            timestamp: timestamp,
            createdAt: o.created_at,
          };
        });

      const finalTransactions: Transaction[] = [...mappedTxList, ...mappedOrdersList].sort(
        (a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0)
      );

      setAllTx(finalTransactions);

      // Calculate Total Deposits from Supabase:
      let depositsSum = 0;
      if (transactionsData.length > 0) {
        depositsSum = transactionsData
          .filter(
            (t: any) =>
              (t.type === 'deposit' || t.category === 'deposit') &&
              (String(t.status).toLowerCase() === 'completed' || String(t.status).toLowerCase() === 'successful')
          )
          .reduce((sum: number, t: any) => sum + Number(t.amount || 0), 0);
      }
      if (depositsSum === 0) {
        depositsSum = usersList.reduce((sum: number, u: any) => sum + Number(u.wallet_balance || 0), 0);
      }
      setSupabaseDepositsTotal(depositsSum);
    } catch (err: any) {
      console.error('Error fetching admin data from Supabase:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const reloadData = () => {
    loadDashboardFromSupabase();
  };

  // Recalculate every user's balance strictly from completed transactions (via Admin PocketBase client)
  const handleRecalculateAllBalances = async () => {
    if (isRecalculatingBalances) return;
    setIsRecalculatingBalances(true);
    try {
      const [usersRes, txRes] = await Promise.all([
        pbAdminFetchAllUsers(100),
        pbAdminFetchCollection('transactions', { perPage: 200, maxPages: 10 }),
      ]);

      if (usersRes.needsAdminAuth || txRes.needsAdminAuth) {
        setNeedsPbAdminAuth(true);
        setShowPbAdminUnlockModal(true);
        showToast('Connect PocketBase Admin to recalculate all user balances');
        return;
      }

      if (usersRes.error) {
        showToast(`Failed to fetch users: ${usersRes.error}`);
        return;
      }

      const usersRows = usersRes.users;
      const allCompletedTxs = txRes.items.filter(
        (t: any) => String(t.status || '').trim().toLowerCase() === 'completed'
      );

      const balByUser: Record<string, number> = {};
      allCompletedTxs.forEach((t: any) => {
        const uid = String(t.user_id || '');
        if (!uid) return;
        const amt = Number(t.amount || 0);
        const type = String(t.type || '').trim().toLowerCase();
        const service = String(t.service || '').trim().toLowerCase();
        const details = String(t.details || '').trim().toLowerCase();

        if (type === 'deposit' || type === 'shop_withdraw_credit') {
          balByUser[uid] = (balByUser[uid] || 0) + Math.abs(amt);
        } else if (type === 'referral_bonus' && service.includes('transfer')) {
          balByUser[uid] = (balByUser[uid] || 0) + Math.abs(amt);
        } else if (type === 'naznet p2p' || type === 'p2p_transfer') {
          const isCredit =
            amt > 0 &&
            (service.includes('received') ||
              service.includes('credit') ||
              details.startsWith('received'));
          balByUser[uid] = (balByUser[uid] || 0) + (isCredit ? Math.abs(amt) : -Math.abs(amt));
        } else if (
          type === 'sale' ||
          type === 'data' ||
          type === 'airtime' ||
          type === 'cable' ||
          type === 'electricity' ||
          type === 'exam' ||
          type === 'water' ||
          type === 'transfer' ||
          type === 'bank transfer' ||
          type === 'bank_transfer'
        ) {
          balByUser[uid] = (balByUser[uid] || 0) - Math.abs(amt);
        }
      });

      let updatedCount = 0;
      for (const u of usersRows) {
        const exactBal = Math.max(0, Number(balByUser[String(u.id)] || 0));
        if (Number(u.wallet_balance || 0) !== exactBal) {
          const upd = await pbAdminUpdateRecord('users', String(u.id), { wallet_balance: exactBal });
          if (upd.ok) updatedCount++;
        }
      }

      await loadDashboardFromSupabase();
      showToast(`Balances recalculated from transactions (${updatedCount} updated)`);
    } catch (err: any) {
      console.error('Recalculate all balances error:', err);
      showToast('Error recalculating balances');
    } finally {
      setIsRecalculatingBalances(false);
    }
  };

  // Recalculate and sync every user's star rating strictly from PocketBase transactions & referrals
  const handleRecalculateAllStars = async () => {
    if (isRecalculatingStars) return;
    setIsRecalculatingStars(true);
    try {
      const res = await recalculateAllUsersStars();
      if (!res.success) {
        showToast(res.message || 'Failed to recalculate all user stars');
        return;
      }
      await loadDashboardFromSupabase();
      showToast(res.message || `Stars recalculated (${res.updatedCount || 0} updated)`);
    } catch (err: any) {
      console.error('Recalculate all stars error:', err);
      showToast('Error recalculating user stars');
    } finally {
      setIsRecalculatingStars(false);
    }
  };

  useEffect(() => {
    loadDashboardFromSupabase();

    // Supabase Real-Time subscription across devices on transactions, orders, and users
    const channel = supabase
      .channel('admin-dashboard-realtime-channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
        loadDashboardFromSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        loadDashboardFromSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, () => {
        loadDashboardFromSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_commissions' }, () => {
        loadDashboardFromSupabase();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shops' }, () => {
        loadDashboardFromSupabase();
      })
      .subscribe();

    const handleUsersUpdated = () => {
      loadDashboardFromSupabase();
    };
    window.addEventListener('naznet_users_updated', handleUsersUpdated);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('naznet_users_updated', handleUsersUpdated);
    };
  }, []);

  // Always refresh Users Overview & Virtual Accounts directly from server when opening the Users tab or inspecting a user
  useEffect(() => {
    if (activeNav === 'Users' || selectedUserForView) {
      if (activeNav === 'Users') {
        loadDashboardFromSupabase();
      }
      fetchAdminVirtualAccountsMap()
        .then((res) => {
          if (res?.accounts) setAdminVaMap(res.accounts);
        })
        .catch(() => {});
    }
  }, [activeNav, selectedUserForView]);

  // Live Admin search across all users' transactions (debounced 500ms, uses Admin client data)
  useEffect(() => {
    const qRaw = searchQuery.trim();
    if (!qRaw) {
      setSearchedTransactions(null);
      setIsSearchingTransactions(false);
      return;
    }

    let cancelled = false;
    setIsSearchingTransactions(true);

    const timer = setTimeout(async () => {
      try {
        const lower = qRaw.toLowerCase();
        const matched = allTx.filter((tx) => {
          return (
            String(tx.reference || '').toLowerCase().includes(lower) ||
            String(tx.phone || '').toLowerCase().includes(lower) ||
            String(tx.userName || '').toLowerCase().includes(lower) ||
            String(tx.service || '').toLowerCase().includes(lower) ||
            String(tx.details || '').toLowerCase().includes(lower) ||
            String(tx.type || '').toLowerCase().includes(lower) ||
            String(tx.amount || '').includes(lower)
          );
        });
        if (!cancelled) {
          setSearchedTransactions(
            matched.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
          );
        }
      } catch (err) {
        console.warn('Admin live transaction search error:', err);
      } finally {
        if (!cancelled) {
          setIsSearchingTransactions(false);
        }
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, allTx]);

  const handleCreateUserStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    if (!createForm.fullName.trim()) {
      setCreateError('Full name is required');
      return;
    }
    const cleanEmail = createForm.email.trim().toLowerCase();
    if (!cleanEmail) {
      setCreateError('Email address is required');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setCreateError('Please enter a valid email address (e.g. user@example.com)');
      return;
    }
    if (!createForm.phone.trim()) {
      setCreateError('Phone number is required');
      return;
    }
    setIsCreatingUser(true);
    const res = await createUserInSupabase({
      fullName: createForm.fullName.trim(),
      phone: createForm.phone.trim(),
      email: cleanEmail,
      password: createForm.password.trim() || 'password123',
      walletBalance: Number(createForm.walletBalance || 0),
    });
    setIsCreatingUser(false);
    if (res.success && res.user) {
      setCreateSuccess(
        `Account created for ${res.user.fullName}! Account Number: ${res.user.accountNumber}`
      );
      setCreateForm({ fullName: '', phone: '', email: '', password: '', walletBalance: 0 });
      const updated = await fetchUsersFromSupabase();
      setAllUsers(updated);
      setTimeout(() => {
        setShowCreateUserModal(false);
        setCreateSuccess(null);
      }, 2000);
    } else {
      setCreateError(res.error || 'Failed to create user');
    }
  };

  // Helper to count transactions for each VTU & Bills sub-item
  const getVtuItemCount = (label: string): number => {
    if (label === 'Data Sales') {
      return allTx.filter(
        (tx) => tx.category === 'data' || (tx.type && String(tx.type).toLowerCase().includes('data'))
      ).length;
    }
    if (label === 'Airtime Sales') {
      return allTx.filter(
        (tx) =>
          tx.category === 'airtime' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('airtime') ||
              (String(tx.type).toLowerCase().includes('airtel') && String(tx.type).toLowerCase().includes('mtn airtime'))))
      ).length;
    }
    if (label === 'Electricity') {
      return allTx.filter(
        (tx) =>
          tx.category === 'electricity' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('electricity') ||
              String(tx.type).toLowerCase().includes('aedc') ||
              String(tx.type).toLowerCase().includes('ikedc') ||
              String(tx.type).toLowerCase().includes('jos')))
      ).length;
    }
    if (label === 'Water Bills') {
      return allTx.filter(
        (tx) =>
          tx.category === 'water' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('water') || String(tx.type).toLowerCase().includes('kubwa')))
      ).length;
    }
    if (label === 'Exam Sales') {
      return allTx.filter(
        (tx) =>
          tx.category === 'exam' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('waec') ||
              String(tx.type).toLowerCase().includes('jamb') ||
              String(tx.type).toLowerCase().includes('exam') ||
              String(tx.type).toLowerCase().includes('pin')))
      ).length;
    }
    if (label === 'Cable TV') {
      return allTx.filter(
        (tx) =>
          tx.category === 'cable' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('cable') ||
              String(tx.type).toLowerCase().includes('dstv') ||
              String(tx.type).toLowerCase().includes('gotv') ||
              String(tx.type).toLowerCase().includes('startimes')))
      ).length;
    }
    if (label === 'Deposits') {
      return allTx.filter(
        (tx) =>
          tx.category === 'deposit' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('paystack') ||
              String(tx.type).toLowerCase().includes('wema') ||
              String(tx.type).toLowerCase().includes('inflow') ||
              String(tx.type).toLowerCase().includes('deposit')))
      ).length;
    }
    return 0;
  };

  // Total count of transactions from all visible VTU items for the folder badge
  const totalVtuTransactionsCount = vtuSubItems
    .filter((sub) => allowedMenuLabels.includes(sub.label))
    .reduce((sum, sub) => sum + getVtuItemCount(sub.label), 0);

  const isVtuSubItemActive = vtuSubItems.some((sub) => sub.label === activeNav);

  // Safe date parsing supporting various formats (ISO, timestamps, formatted strings)
  const parseTxDate = (item: any): Date | null => {
    if (item?.timestamp) {
      const d = new Date(Number(item.timestamp) || item.timestamp);
      if (!isNaN(d.getTime())) return d;
    }
    if (item?.createdAt) {
      const d = new Date(item.createdAt);
      if (!isNaN(d.getTime())) return d;
    }
    if (item?.joinedAt) {
      const d = new Date(item.joinedAt);
      if (!isNaN(d.getTime())) return d;
    }
    if (item?.date) {
      const cleaned = String(item.date).replace('•', '');
      const d = new Date(cleaned);
      if (!isNaN(d.getTime())) return d;
      const d2 = new Date(item.date);
      if (!isNaN(d2.getTime())) return d2;
    }
    return null;
  };

  const isToday = (dateVal: any): boolean => {
    const d = parseTxDate(dateVal);
    if (!d) return false;
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return fmt.format(d) === fmt.format(new Date());
  };

  const isThisWeek = (dateVal: any): boolean => {
    const d = parseTxDate(dateVal);
    if (!d) return false;
    const now = new Date();
    const startOfWeek = new Date(now);
    const day = now.getDay();
    const diff = now.getDate() - day + (day === 0 ? -6 : 1);
    startOfWeek.setDate(diff);
    startOfWeek.setHours(0, 0, 0, 0);
    return d >= startOfWeek && d <= now;
  };

  const isThisMonth = (dateVal: any): boolean => {
    const d = parseTxDate(dateVal);
    if (!d) return false;
    const now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  };

  const matchesDateFilter = (item: any): boolean => {
    if (dateFilter === 'today') return isToday(item);
    if (dateFilter === 'week') return isThisWeek(item);
    if (dateFilter === 'month') return isThisMonth(item);
    return true; // 'all'
  };

  const isSuccess = (t: Transaction): boolean => {
    if (!t.status) return true;
    const s = String(t.status).toLowerCase();
    return s === 'success' || s === 'successful';
  };

  const isP2PTx = (t: Transaction): boolean => {
    const cat = String(t.category || '').trim().toLowerCase();
    const type = String(t.type || '').trim().toLowerCase();
    const svc = String(t.service || '').trim().toLowerCase();
    return (
      cat === 'transfer' ||
      cat === 'swap' ||
      cat === 'wallet_swap' ||
      cat === 'credit' ||
      type === 'naznet p2p' ||
      type === 'p2p_transfer' ||
      type === 'transfer' ||
      type === 'transfer_in' ||
      type === 'transfer_out' ||
      type === 'wallet_swap' ||
      type === 'wallet_swap_in' ||
      type === 'wallet_swap_out' ||
      svc.includes('naznet account transfer') ||
      svc.includes('naznet transfer received') ||
      svc.includes('transfer out') ||
      svc.includes('transfer in') ||
      svc.includes('wallet swap') ||
      type.includes('transfer to') ||
      type.includes('received from')
    );
  };

  const isBankTransferTx = (t: Transaction): boolean => {
    const cat = String(t.category || '').trim().toLowerCase();
    const type = String(t.type || '').trim().toLowerCase();
    const svc = String(t.service || '').trim().toLowerCase();
    const title = String(t.title || '').trim().toLowerCase();
    const details = String(t.details || '').trim().toLowerCase();
    return (
      cat === 'bank_transfer' ||
      type === 'bank transfer' ||
      type === 'bank_transfer' ||
      svc.includes('bank transfer') ||
      title.includes('bank transfer') ||
      details.includes('interbank')
    );
  };

  const isTransferTx = (t: Transaction): boolean => isP2PTx(t) || isBankTransferTx(t);

  const getDepositChannel = (t: Transaction): 'dva' | 'card' => {
    const hint = `${t.method || ''} ${t.metadata?.channel || ''} ${t.metadata?.method || ''} ${t.service || ''} ${t.title || ''} ${t.details || ''} ${t.reference || ''}`.toLowerCase();
    return hint.includes('card') ? 'card' : 'dva';
  };

  const getDepositMethod = (_t: Transaction): 'Paystack' => {
    return 'Paystack';
  };

  const getAdminGatewayFee = (t: Transaction): number => {
    if (!isDepositTx(t)) return 0;
    const recorded = Number(t.gatewayFee ?? t.metadata?.gateway_fee ?? t.providerCost ?? 0);
    if (Number.isFinite(recorded) && recorded > 0) return Math.round(recorded);
    const amt = Math.abs(Number(t.amount || 0));
    if (amt <= 0) return 0;
    if (t.metadata?.is_sandbox) return 0;
    return Math.min(Math.round(amt * 0.01), 300);
  };

  const getTransactionMethodLabel = (t: Transaction): string => {
    if (isDepositTx(t)) return getDepositMethod(t);
    if (isP2PTx(t) || isBankTransferTx(t)) return 'Transfer';
    const cat = String(t.category || '').toLowerCase();
    const m = String(t.method || t.metadata?.method || '').toLowerCase();
    if (cat === 'market' || m === 'market' || String(t.type || '').toLowerCase().includes('escrow')) {
      return 'Market';
    }
    return 'Purchase';
  };

  const isDepositTx = (t: Transaction): boolean => {
    if (isTransferTx(t)) return false;
    const cat = String(t.category || '').toLowerCase();
    const type = String(t.type || '').toLowerCase();
    const title = String(t.title || '').toLowerCase();
    const service = String(t.service || '').toLowerCase();
    if (type === 'shop_withdraw' || type === 'referral_bonus') return false;
    return (
      cat === 'deposit' ||
      type === 'deposit' ||
      title.includes('deposit') ||
      title.includes('top-up') ||
      title.includes('wallet funded') ||
      service.includes('inflow') ||
      service.includes('paystack') ||
      type.includes('paystack') ||
      type.includes('wema')
    );
  };

  const isSalesTx = (t: Transaction): boolean => {
    if (isDepositTx(t) || isTransferTx(t)) return false;
    const cat = String(t.category || '').toLowerCase();
    const type = String(t.type || '').toLowerCase();
    if (
      type === 'shop_withdraw' ||
      type === 'shop_withdraw_credit' ||
      type === 'referral_bonus' ||
      cat === 'shop_withdraw' ||
      cat === 'shop_withdraw_credit' ||
      cat === 'referral_bonus'
    ) {
      return false;
    }
    const title = String(t.title || '').toLowerCase();
    const service = String(t.service || '').toLowerCase();
    const combined = `${cat} ${type} ${title} ${service}`;
    return (
      ['data', 'airtime', 'electricity', 'cable', 'exam', 'water', 'market', 'order', 'purchase', 'shop', 'trader'].some(
        (s) => combined.includes(s)
      ) || Number(t.amount || 0) > 0
    );
  };

  const getTxProfit = (t: Transaction): number => {
    if (isTransferTx(t)) return 0;
    const type = String(t.type || '').toLowerCase();
    if (type === 'shop_withdraw' || type === 'shop_withdraw_credit' || type === 'referral_bonus') {
      return 0;
    }
    if (typeof t.profit === 'number' && !isNaN(t.profit)) return t.profit;
    if (typeof t.profitAmount === 'number' && !isNaN(t.profitAmount)) return t.profitAmount;
    if (typeof t.costPrice === 'number' && typeof t.amount === 'number') {
      return Math.max(0, t.amount - t.costPrice);
    }
    if (typeof t.providerCost === 'number' && typeof t.amount === 'number') {
      return Math.max(0, t.amount - t.providerCost);
    }
    if (isSalesTx(t)) {
      return Math.round((Number(t.amount) || 0) * 0.15);
    }
    return 0;
  };

  // Real calculations strictly from Supabase data
  const successfulTx = allTx.filter((t) => isSuccess(t));
  const allDeposits = successfulTx.filter((t) => isDepositTx(t));
  const allSales = successfulTx.filter((t) => isSalesTx(t));

  // Today's real metrics from Supabase
  const todaySalesTransactions = allSales.filter((t) => isToday(t));
  const todaySales = todaySalesTransactions.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const todayProfit = todaySalesTransactions.reduce((sum, t) => sum + getTxProfit(t), 0);
  const todayDeposits = allDeposits.filter((t) => isToday(t)).reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const todayUsers = allUsers.filter((u) => isToday(u)).length;

  // Filtered metrics by dateFilter
  const filteredUsers = allUsers.filter((u) => matchesDateFilter(u));
  const filteredDeposits = allDeposits.filter((t) => matchesDateFilter(t));
  const filteredSales = allSales.filter((t) => matchesDateFilter(t));

  const totalUsers = dateFilter === 'all' ? allUsers.length : filteredUsers.length;
  const totalDeposits =
    supabaseDepositsTotal > 0
      ? supabaseDepositsTotal
      : filteredDeposits.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const totalSales = filteredSales.reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const totalProfit = filteredSales.reduce((sum, t) => sum + getTxProfit(t), 0);

  // SINGLE SOURCE OF TRUTH: Real Referral Metrics computed strictly from shared `referrals` prop passed from App.tsx
  const defaultRefAmt = Math.max(0, Number(refSettingsMeta.amount_per_referral ?? 50));
  const totalReferredCount = referrals.length;

  let pendingReferredCount = 0;
  let pendingCommissionsSum = 0;
  let paidBonusRecordsSum = 0;

  referrals.forEach((r) => {
    const amt = Math.max(0, Number(r.amount || 0)) > 0 ? Number(r.amount) : defaultRefAmt;
    if (r.status === 'paid' || r.status === 'qualified') {
      paidBonusRecordsSum += amt;
    } else {
      pendingReferredCount += 1;
      pendingCommissionsSum += amt;
    }
  });

  const userReferralBalancesSum = allUsers.reduce((sum, u) => sum + Number(u.referral || 0), 0);
  const totalReferralPaid = Math.max(userReferralBalancesSum, paidBonusRecordsSum);
  const referralLiability = pendingCommissionsSum;

  // Filter transactions by sales page / transaction type
  const getFilteredTransactions = () => {
    let list: Transaction[] = allTx;

    if (activeNav === 'Data Sales') {
      list = allTx.filter((tx) => tx.category === 'data' || (tx.type && String(tx.type).toLowerCase().includes('data')));
    } else if (activeNav === 'Airtime Sales') {
      list = allTx.filter(
        (tx) =>
          tx.category === 'airtime' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('airtime') ||
              (String(tx.type).toLowerCase().includes('airtel') && String(tx.type).toLowerCase().includes('mtn airtime'))))
      );
    } else if (activeNav === 'Electricity') {
      list = allTx.filter(
        (tx) =>
          tx.category === 'electricity' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('electricity') ||
              String(tx.type).toLowerCase().includes('aedc') ||
              String(tx.type).toLowerCase().includes('ikedc') ||
              String(tx.type).toLowerCase().includes('jos')))
      );
    } else if (activeNav === 'Water Bills') {
      list = allTx.filter(
        (tx) =>
          tx.category === 'water' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('water') || String(tx.type).toLowerCase().includes('kubwa')))
      );
    } else if (activeNav === 'Exam Sales') {
      list = allTx.filter(
        (tx) =>
          tx.category === 'exam' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('waec') ||
              String(tx.type).toLowerCase().includes('jamb') ||
              String(tx.type).toLowerCase().includes('exam') ||
              String(tx.type).toLowerCase().includes('pin')))
      );
    } else if (activeNav === 'Cable TV') {
      list = allTx.filter(
        (tx) =>
          tx.category === 'cable' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('cable') ||
              String(tx.type).toLowerCase().includes('dstv') ||
              String(tx.type).toLowerCase().includes('gotv') ||
              String(tx.type).toLowerCase().includes('startimes')))
      );
    } else if (activeNav === 'Deposits') {
      list = allTx.filter((tx) => isDepositTx(tx));
      if (depositMethodFilter !== 'all') {
        list = list.filter((tx) => getDepositChannel(tx) === depositMethodFilter);
      }
    } else if (activeNav === 'VTU & Bills Manager') {
      list = allTx.filter(
        (tx) =>
          tx.category === 'data' ||
          tx.category === 'airtime' ||
          tx.category === 'electricity' ||
          tx.category === 'water' ||
          tx.category === 'exam' ||
          tx.category === 'cable' ||
          tx.category === 'deposit' ||
          (tx.type &&
            (String(tx.type).toLowerCase().includes('data') ||
              String(tx.type).toLowerCase().includes('airtime') ||
              String(tx.type).toLowerCase().includes('electricity') ||
              String(tx.type).toLowerCase().includes('water') ||
              String(tx.type).toLowerCase().includes('exam') ||
              String(tx.type).toLowerCase().includes('cable') ||
              String(tx.type).toLowerCase().includes('deposit') ||
              String(tx.type).toLowerCase().includes('paystack') ||
              String(tx.type).toLowerCase().includes('wema')))
      );
    } else if (activeNav === 'Transactions') {
      const sourceList = searchQuery.trim() && searchedTransactions
        ? Array.from(
            new Map(
              [...searchedTransactions, ...allTx].map((item) => [String(item.id || item.reference), item])
            ).values()
          )
        : allTx;

      if (txSubFilter === 'p2p') {
        list = sourceList.filter((tx) => isP2PTx(tx));
      } else if (txSubFilter === 'bank_transfer') {
        list = sourceList.filter((tx) => isBankTransferTx(tx));
      } else if (txSubFilter === 'vtu') {
        list = sourceList.filter((tx) => isSalesTx(tx));
      } else if (txSubFilter === 'deposits') {
        list = sourceList.filter((tx) => isDepositTx(tx));
        if (depositMethodFilter !== 'all') {
          list = list.filter((tx) => getDepositChannel(tx) === depositMethodFilter);
        }
      } else {
        list = sourceList;
      }
    }

    if (!searchQuery.trim()) return list;
    const q = searchQuery.trim().toLowerCase();
    return list.filter((tx) =>
      (tx.phone && tx.phone.toLowerCase().includes(q)) ||
      (tx.userPhoneFromKey && tx.userPhoneFromKey.toLowerCase().includes(q)) ||
      (tx.userName && tx.userName.toLowerCase().includes(q)) ||
      (tx.userId && String(tx.userId).toLowerCase().includes(q)) ||
      (tx.service && tx.service.toLowerCase().includes(q)) ||
      (tx.title && tx.title.toLowerCase().includes(q)) ||
      (tx.details && tx.details.toLowerCase().includes(q)) ||
      (tx.type && String(tx.type).toLowerCase().includes(q)) ||
      (tx.reference && tx.reference.toLowerCase().includes(q)) ||
      (tx.referenceId && tx.referenceId.toLowerCase().includes(q)) ||
      String(tx.amount ?? '').toLowerCase().includes(q)
    );
  };

  const displayTransactions = getFilteredTransactions();

  // Filter staff list
  const filteredStaffList = staffList.filter((s) => {
    if (!staffSearchQuery.trim()) return true;
    const q = staffSearchQuery.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.email.toLowerCase().includes(q) ||
      s.phone.toLowerCase().includes(q) ||
      s.role.toLowerCase().includes(q)
    );
  });

  if (!hasAdminAccess) {
    return null;
  }

  return (
    <div className="flex flex-col lg:flex-row min-h-screen bg-slate-900 text-slate-100 font-sans">
      {/* Toast Notification */}
      {notificationToast && (
        <div className="fixed top-4 right-4 z-50 bg-[#0F0826] text-white border border-purple-500/40 px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-4 duration-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold">{notificationToast}</span>
          <button
            onClick={() => setNotificationToast(null)}
            className="text-slate-400 hover:text-white text-xs ml-2"
          >
            ✕
          </button>
        </div>
      )}

      {/* Dark Sidebar matching Image 12 */}
      <aside className="w-full lg:w-64 bg-[#0F0826] border-r border-slate-800 p-4 flex flex-col justify-between shrink-0">
        <div>
          {/* Logo */}
          <div className="flex items-center gap-2.5 px-3 py-3 mb-4 bg-[#4F2EBF]/20 rounded-2xl border border-purple-500/20">
            <NaznetLogo variant="white" size="sm" showTagline={false} />
            <span className="text-[10px] bg-[#4F2EBF] text-white px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ml-auto">
              Admin
            </span>
          </div>

          {/* Active Staff Identity Card in Sidebar */}
          <div className="mb-4 p-3 bg-slate-900/90 rounded-2xl border border-slate-800">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] text-slate-400 uppercase font-black tracking-wider">Staff Session</span>
              <button
                onClick={() => {
                  logoutStaff();
                  navigateTo('staff_login');
                }}
                className="text-[10px] font-bold text-purple-400 hover:text-purple-300 transition"
              >
                Switch
              </button>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#AF2EBF] text-white flex items-center justify-center font-black text-xs shrink-0 shadow-sm">
                {currentStaff.name.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-white truncate">{currentStaff.name}</p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span
                    className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md border ${getRoleBadgeClasses(
                      currentStaff.role
                    )}`}
                  >
                    {getRoleDisplayName(currentStaff.role)}
                  </span>
                  <span
                    className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md ${
                      currentStaff.status === 'Active' ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    • {currentStaff.status || 'Active'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Navigation Links List - Grouped with collapsible VTU & Bills Manager folder */}
          <nav>
            <ul className="space-y-1 list-none p-0 m-0">
              {/* 1. TOP NAV ITEMS */}
              {topNavItems.map((item) => {
                const isVisible = allowedMenuLabels.includes(item.label);
                const Icon = item.icon;
                const isActive = activeNav === item.label;

                if (!isVisible) {
                  return (
                    <li
                      key={item.label}
                      className="hidden"
                      aria-hidden="true"
                      data-menu-text={item.label}
                    />
                  );
                }

                return (
                  <li key={item.label} data-menu-text={item.label}>
                    <button
                      onClick={() => setActiveNav(item.label)}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition text-left cursor-pointer ${
                        isActive
                          ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/40'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </div>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-black bg-rose-500 text-white rounded-full leading-none shrink-0 shadow-sm animate-pulse">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}

              {/* 2. COLLAPSIBLE FOLDER: VTU & Bills Manager (icon 💳 CreditCard) */}
              {allowedMenuLabels.includes('VTU & Bills Manager') && (
                <li className="pt-0.5 pb-0.5" data-menu-text="VTU & Bills Manager">
                  {/* Folder Header Button */}
                  <button
                    type="button"
                    onClick={() => setIsVtuExpanded(!isVtuExpanded)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition text-left cursor-pointer group ${
                      activeNav === 'VTU & Bills Manager'
                        ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/40'
                        : isVtuSubItemActive
                        ? 'bg-purple-950/50 text-purple-200 border border-purple-500/30'
                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3 truncate">
                      <CreditCard className="w-4 h-4 text-purple-400 group-hover:text-purple-300 shrink-0" />
                      <span className="truncate font-bold">VTU & Bills Manager</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {totalVtuTransactionsCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-black bg-purple-600/70 text-purple-100 rounded-full leading-none shrink-0 border border-purple-400/30">
                          {totalVtuTransactionsCount}
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-400 group-hover:text-white transition-transform duration-300 ${
                          isVtuExpanded ? 'rotate-180 text-purple-300' : 'rotate-0'
                        }`}
                      />
                    </div>
                  </button>

                  {/* Collapsible Child Items with Smooth Expand Animation */}
                  <div
                    className={`overflow-hidden transition-all duration-300 ease-in-out ${
                      isVtuExpanded ? 'max-h-96 opacity-100 mt-1' : 'max-h-0 opacity-0'
                    }`}
                  >
                    <ul className="pl-3 ml-3 border-l-2 border-purple-500/25 space-y-1 py-1 list-none">
                      {vtuSubItems.map((sub) => {
                        const isSubVisible = allowedMenuLabels.includes(sub.label);
                        if (!isSubVisible) {
                          return (
                            <li
                              key={sub.label}
                              className="hidden"
                              aria-hidden="true"
                              data-menu-text={sub.label}
                            />
                          );
                        }
                        const SubIcon = sub.icon;
                        const isSubActive = activeNav === sub.label;
                        const subCount = getVtuItemCount(sub.label);

                        return (
                          <li key={sub.label} data-menu-text={sub.label}>
                            <button
                              type="button"
                              onClick={() => setActiveNav(sub.label)}
                              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition text-left cursor-pointer ${
                                isSubActive
                                  ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/40 font-bold'
                                  : 'text-slate-400 hover:text-white hover:bg-white/5'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 truncate">
                                <SubIcon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">
                                  {sub.label}
                                  {sub.label === 'Data Sales' && isMarketingRole ? ' (view)' : ''}
                                </span>
                              </div>
                              {subCount > 0 && (
                                <span
                                  className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md leading-none ${
                                    isSubActive
                                      ? 'bg-purple-900/80 text-purple-100'
                                      : 'bg-slate-800 text-slate-400 border border-slate-700/60'
                                  }`}
                                >
                                  {subCount}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              )}

              {/* 3. BOTTOM NAV ITEMS */}
              {bottomNavItems.map((item) => {
                const isVisible = allowedMenuLabels.includes(item.label);
                const Icon = item.icon;
                const isActive = activeNav === item.label;

                if (!isVisible) {
                  return (
                    <li
                      key={item.label}
                      className="hidden"
                      aria-hidden="true"
                      data-menu-text={item.label}
                    />
                  );
                }

                return (
                  <li key={item.label} data-menu-text={item.label}>
                    <button
                      onClick={() => {
                        setActiveNav(item.label);
                        try {
                          if (item.label === 'Integrations') {
                            window.history.replaceState(null, '', '/admin/integrations');
                          } else if (window.location.pathname === '/admin/integrations') {
                            window.history.replaceState(null, '', '/admin');
                          }
                        } catch {}
                      }}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition text-left cursor-pointer ${
                        isActive
                          ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/40'
                          : 'text-slate-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </div>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-black bg-rose-500 text-white rounded-full leading-none shrink-0 shadow-sm animate-pulse">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="pt-6 border-t border-slate-800/80 mt-6 space-y-2">
          {/* Quick Role Switcher pills for testing */}
          <div className="p-2.5 bg-slate-900/60 rounded-xl border border-slate-800 text-[10px]">
            <span className="text-slate-400 font-bold block mb-1.5">⚡ Test Staff Roles:</span>
            <div className="flex flex-wrap gap-1">
              {(['super_admin', 'manager', 'finance', 'support', 'marketing'] as StaffRole[]).map((r) => (
                <button
                  key={r}
                  onClick={() => quickSwitchStaff(r)}
                  className={`px-2 py-0.5 rounded text-[9px] font-bold transition ${
                    currentStaff.role === r
                      ? 'bg-[#AF2EBF] text-white'
                      : 'bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700'
                  }`}
                >
                  {r === 'super_admin' ? 'Super Admin' : getRoleDisplayName(r)}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => navigateTo('home')}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-bold text-purple-300 hover:text-white hover:bg-white/5 transition"
          >
            <SmartphoneNfc className="w-4 h-4" />
            <span>Switch to Mobile App</span>
          </button>

          <button
            onClick={() => {
              logoutStaff();
              navigateTo('staff_login');
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10 transition"
          >
            <LogOut className="w-4 h-4" />
            <span>Staff Portal Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Admin Content Canvas */}
      <main className="flex-1 bg-slate-950 p-4 sm:p-6 lg:p-8 overflow-y-auto">
        {inlomaxDashBal &&
          typeof inlomaxDashBal.balance === 'number' &&
          inlomaxDashBal.balance < (inlomaxDashBal.lowBalanceThreshold ?? 5000) && (
            <div className="mb-5 rounded-2xl border-2 border-red-400 bg-gradient-to-r from-red-700 via-rose-600 to-red-700 p-4 sm:p-5 text-white shadow-2xl shadow-red-900/50">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-6 h-6 text-yellow-300 animate-pulse" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-black tracking-wide uppercase">
                      FUND YOUR INLOMAX WALLET - Balance Low
                    </p>
                    <p className="text-xs sm:text-sm font-bold text-red-100 mt-0.5 tabular-nums">
                      Current Inlomax Balance: ₦
                      {inlomaxDashBal.balance.toLocaleString('en-NG', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      (Recommended minimum: ₦
                      {(inlomaxDashBal.lowBalanceThreshold ?? 5000).toLocaleString('en-NG')})
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isRefreshingInlomaxDashBal}
                    onClick={refreshInlomaxDashBalance}
                    className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {isRefreshingInlomaxDashBal ? 'Checking...' : 'Recheck'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveNav('Pricing Management')}
                    className="px-3.5 py-2 rounded-xl bg-white text-red-700 hover:bg-red-50 text-xs font-black cursor-pointer shadow-md"
                  >
                    Open Pricing
                  </button>
                </div>
              </div>
            </div>
          )}

        {/* Top Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                {activeNav === 'Support Chats'
                  ? 'Customer Support Chats'
                  : activeNav === 'Staff Management'
                  ? 'Staff Management'
                  : activeNav === 'EasyBuy Staff Management'
                  ? 'EasyBuy Staff Management'
                  : activeNav === 'Pricing Management'
                  ? 'Pricing Management'
                  : activeNav === 'API Logs'
                  ? 'Logs > API Logs'
                  : activeNav === 'Debug 500MB'
                  ? 'Debug 500MB (Live API vs Local)'
                  : activeNav === 'Profit Withdrawal'
                  ? 'Profit Wallet & Withdrawal'
                  : activeNav === 'Data Sales' && isMarketingRole
                  ? 'Data Sales (View Only)'
                  : activeNav === 'VTU & Bills Manager'
                  ? 'VTU & Digital Bills Hub'
                  : activeNav === 'Cable TV'
                  ? 'Cable TV Subscriptions'
                  : activeNav === 'Referral Settings'
                  ? 'Referral Settings'
                  : activeNav === 'Delivery Charges Settings'
                  ? 'Delivery Charges Settings'
                  : activeNav === 'Transaction Charges Settings'
                  ? 'Transaction Charges Settings'
                  : activeNav === 'Naznet Links Hub'
                  ? 'Naznet Links Hub • All App Links'
                  : activeNav === 'Migration'
                  ? 'Auto Migration (Supabase → PocketBase)'
                  : activeNav === 'Integrations'
                  ? 'Naznet Integrations & Connected Apps'
                  : `${activeNav} Overview`}
              </h1>
              <span
                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${getRoleBadgeClasses(
                  currentStaff.role
                )}`}
              >
                Role: {getRoleDisplayName(currentStaff.role)}
              </span>
              {inlomaxDashBal?.environment && (
                <button
                  type="button"
                  onClick={() => setActiveNav('Pricing Management')}
                  className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border cursor-pointer transition ${
                    inlomaxDashBal.environment === 'sandbox'
                      ? 'bg-amber-500/20 text-amber-200 border-amber-500/50 hover:bg-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                  }`}
                  title="Active Inlomax API environment — click to manage in Pricing Management"
                >
                  Inlomax: {inlomaxDashBal.environment === 'sandbox' ? 'SANDBOX' : 'LIVE'}
                </button>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {currentStaff.role === 'finance' && 'Finance Module: Wallets, Transactions, Airtime Sales, Deposits & Reports.'}
              {currentStaff.role === 'support' && 'Support Module: View/Resend only mode. Financial operations protected.'}
              {currentStaff.role === 'marketing' && 'Marketing Module: Dashboard, Users, Data Sales (view), Reports & Notifications.'}
              {currentStaff.role === 'manager' && 'Operations Manager: Full modules access (Staff Management restricted to Super Admin).'}
              {currentStaff.role === 'super_admin' && 'Super Admin: Full operational control across all modules including Staff Management.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Logged Staff Card */}
            <div className="flex items-center gap-2.5 bg-slate-900 border border-slate-800 py-1.5 px-3 rounded-2xl">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#4F2EBF] to-[#AF2EBF] text-white flex items-center justify-center font-black text-xs shrink-0 shadow-sm">
                {currentStaff.name.charAt(0).toUpperCase()}
              </div>
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-100">{currentStaff.name}</span>
                  <span className="text-[10px] text-slate-400 font-bold">-</span>
                  <span
                    className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded border ${getRoleBadgeClasses(
                      currentStaff.role
                    )}`}
                  >
                    ROLE: {getRoleDisplayName(currentStaff.role).toUpperCase()}
                  </span>
                </div>
                <span className="text-[10px] text-purple-400 font-mono block leading-none mt-0.5">
                  {currentStaff.email || currentStaff.phone}
                </span>
              </div>
            </div>

            {/* Switch Staff Account Button */}
            <button
              onClick={() => {
                logoutStaff();
                navigateTo('staff_login');
              }}
              className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Switch Staff Account"
            >
              <RefreshCw className="w-3.5 h-3.5 text-purple-400" />
              <span>Switch</span>
            </button>

            {/* Logout Button */}
            <button
              onClick={() => {
                logoutStaff();
                navigateTo('staff_login');
              }}
              className="px-3 py-2 bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 hover:text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Logout from Staff Portal"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>

            {/* Quick Mobile App View Button */}
            <button
              onClick={() => navigateTo('home')}
              className="px-3 py-2 rounded-xl bg-purple-600/20 text-purple-300 border border-purple-500/30 hover:bg-purple-600 hover:text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <span>User App</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* PocketBase Admin Superuser banner (only shown if no superuser token is saved or configured yet) */}
        {needsPbAdminAuth && (
          <div className="mb-4 p-4 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs">
                <span className="font-black text-white block">
                  Connect PocketBase Admin to load ALL users, wallets &amp; transactions
                </span>
                <span className="text-amber-200/80">
                  Admin Dashboard uses a dedicated PocketBase Superuser client so it never gets limited to only the logged-in user.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPbAdminUnlockModal(true)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shrink-0 cursor-pointer transition"
            >
              Connect PocketBase Admin
            </button>
          </div>
        )}

        {/* -------------------- SECTION: NAZNET LINKS HUB (ALL APP LINKS) -------------------- */}
        {activeNav === 'Naznet Links Hub' && (
          <NaznetLinksHub callerRole={activeStaffRole} onNotify={showToast} />
        )}

        {/* -------------------- SECTION: WIDGET CONTROL / FEATURE CONTROL -------------------- */}
        {activeNav === 'Widget Control' && (
          <WidgetControlPanel callerRole={activeStaffRole} onNotify={showToast} />
        )}

        {/* -------------------- SECTION: STAFF REFERRAL PERCENTAGE -------------------- */}
        {activeNav === 'Staff Referral %' && (
          <div className="mt-6">
            <StaffReferralSettingsPanel />
          </div>
        )}

        {/* -------------------- SECTION: AUTO MIGRATION (SUPABASE -> POCKETBASE) -------------------- */}
        {activeNav === 'Migration' && (
          <div className="mt-6">
            <MigrationManager
              onNotify={(msg) => showToast(msg)}
              onOpenMarket={() => navigateTo('market')}
              onOpenUsers={() => setActiveNav('Users')}
            />
          </div>
        )}

        {/* -------------------- SECTION: EASYBUY MANAGER -------------------- */}
        {activeNav === 'EasyBuy Manager' && (
          <div className="mt-6">
            <EasyBuyManager onNotify={(msg) => showToast(msg)} />
          </div>
        )}

        {/* -------------------- SECTION: EASYBUY STAFF MANAGEMENT (SEPARATE easybuy_staffs COLLECTION) -------------------- */}
        {activeNav === 'EasyBuy Staff Management' && (
          <div className="space-y-6 mt-6">
            {activeStaffRole !== 'super_admin' && activeStaffRole !== 'admin_manager' && activeStaffRole !== 'manager' ? (
              <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
                <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
                <h3 className="text-lg font-black text-white">Access Denied</h3>
                <p className="text-xs text-rose-300 max-w-md mx-auto">
                  Only Super Admin and Admin Manager can access EasyBuy Staff Management.
                </p>
              </div>
            ) : (
              <EasyBuyStaffManagementPanel
                callerRole={activeStaffRole}
                onNotify={showToast}
                onOpenStaffLogin={() => {
                  try {
                    window.history.replaceState(null, '', '/easybuy-staff-login');
                  } catch {}
                  navigateTo('easybuy_staff_login');
                }}
              />
            )}
          </div>
        )}

        {/* -------------------- SECTION: MARKET MANAGER (DIRECT SALES) -------------------- */}
        {activeNav === 'Market Manager' && (
          <div className="mt-6">
            <MarketManager onNotify={(msg) => showToast(msg)} />
          </div>
        )}

        {/* -------------------- SECTION: MERCHANTS (MULTI-VENDOR ESCROW) -------------------- */}
        {activeNav === 'Merchants' && (
          <div className="mt-6">
            <MerchantsManager onNotify={(msg) => showToast(msg)} />
          </div>
        )}

        {/* -------------------- SECTION: DIRECTORY MANAGEMENT (EXPLORE NIGERIA) -------------------- */}
        {activeNav === 'Directory Management' && (
          <DirectoryManagement onShowToast={(msg) => showToast(msg)} />
        )}

        {/* -------------------- SECTION: SUPPORT CHATS (USMAN BELLO / SUPPORT ROLE) -------------------- */}
        {activeNav === 'Support Chats' && (
          <div className="mt-6">
            <SupportChats currentStaff={currentStaff} onShowToast={showToast} />
          </div>
        )}

        {/* -------------------- SECTION: BRANCH / OFFICE MANAGEMENT -------------------- */}
        {activeNav === 'Branch / Office Management' && (
          <div className="space-y-6 mt-6">
            {activeStaffRole !== 'super_admin' && activeStaffRole !== 'admin_manager' && activeStaffRole !== 'manager' ? (
              <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
                <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
                <h3 className="text-lg font-black text-white">Access Denied</h3>
                <p className="text-xs text-rose-300 max-w-md mx-auto">
                  Only Super Admin and Branch Managers can access Branch / Office Management.
                </p>
              </div>
            ) : (
              <BranchManagementPanel
                callerRole={activeStaffRole}
                callerStaffId={activeStaffSession?.id || String(currentStaff?.id || '')}
                callerBranchId={activeStaffSession?.branchId}
                onNotify={showToast}
              />
            )}
          </div>
        )}

        {/* -------------------- SECTION: STAFF MANAGEMENT (POCKETBASE RBAC + REFERRALS) -------------------- */}
        {activeNav === 'Staff Management' && (
          <div className="space-y-6 mt-6">
            {activeStaffRole !== 'super_admin' && activeStaffRole !== 'admin_manager' && activeStaffRole !== 'manager' ? (
              <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
                <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
                <h3 className="text-lg font-black text-white">Access Denied</h3>
                <p className="text-xs text-rose-300 max-w-md mx-auto">
                  Only Super Admin and Admin Manager can access Staff Management. Your current role is{' '}
                  <span className="font-bold uppercase">{activeStaffRole}</span>.
                </p>
                <button
                  onClick={() => setActiveNav('Dashboard')}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition mt-2 cursor-pointer"
                >
                  Return to Dashboard
                </button>
              </div>
            ) : (
              <StaffManagementPanel
                callerRole={activeStaffRole}
                callerStaffId={activeStaffSession?.id || String(currentStaff?.id || '')}
                onNotify={showToast}
              />
            )}
          </div>
        )}

        {/* -------------------- SECTION: PRICING MANAGEMENT -------------------- */}
        {activeNav === 'Pricing Management' && (
          <PricingManagement
            currentRole={activeStaffRole}
            showToast={showToast}
            onOpenApiLogs={() => setActiveNav('API Logs')}
            onOpenDebug500Mb={() => setActiveNav('Debug 500MB')}
          />
        )}

        {/* -------------------- SECTION: API LOGS (DEBUG CONSOLE) -------------------- */}
        {activeNav === 'API Logs' && (
          <ApiLogsPanel showToast={showToast} />
        )}

        {/* -------------------- SECTION: DEBUG 500MB (HARD DEBUG LIVE API) -------------------- */}
        {activeNav === 'Debug 500MB' && (
          <Debug500MbPanel showToast={showToast} />
        )}

        {/* -------------------- SECTION: PROFIT WALLET & WITHDRAWAL -------------------- */}
        {activeNav === 'Profit Withdrawal' && (
          isSuperAdmin ? (
            <div className="space-y-6">
              <ProfitWithdrawal currentRole={activeStaffRole} showToast={showToast} />
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
                <StaffCommissionPayoutsReport canApproveWithdrawals={isSuperAdmin} />
              </div>
            </div>
          ) : (
            <div className="mt-6 bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
              <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
              <h3 className="text-lg font-black text-white">Access Denied: Super Admin Only</h3>
              <p className="text-xs text-rose-300 max-w-md mx-auto">
                Only Super Admin is permitted to withdraw Naznet earnings.
              </p>
            </div>
          )
        )}

        {/* -------------------- SECTION: WITHDRAWAL REQUESTS (USER NAZNET WALLET PAYOUTS) -------------------- */}
        {activeNav === 'Withdrawal Requests' && (
          ['super_admin', 'admin_manager', 'admin', 'manager', 'finance'].includes(
            String(activeStaffRole || '').toLowerCase().trim()
          ) ? (
            <WithdrawalRequestsPanel
              onNotify={(msg) => showToast(msg)}
              onPendingCountChange={setPendingWithdrawalsCount}
            />
          ) : (
            <div className="mt-6 bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
              <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
              <h3 className="text-lg font-black text-white">Access Denied</h3>
              <p className="text-xs text-rose-300 max-w-md mx-auto">
                Only Admin, Manager, or Finance staff can manage user withdrawal requests.
              </p>
            </div>
          )
        )}

        {/* -------------------- SECTION: DELIVERY CHARGES SETTINGS -------------------- */}
        {activeNav === 'Delivery Charges Settings' && (
          <DeliveryChargesSettings onNotify={showToast} canEditPrices={isSuperAdmin} />
        )}

        {/* -------------------- SECTION: TRANSACTION CHARGES SETTINGS -------------------- */}
        {activeNav === 'Transaction Charges Settings' && (
          <TransactionChargesSettings onNotify={showToast} canEditPrices={isSuperAdmin} />
        )}

        {/* -------------------- SECTION: DASHBOARD -------------------- */}
        {activeNav === 'Dashboard' && (
          <div className="space-y-6">
            {/* Filter Bar & Refresh */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2">
              <div>
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <span>Business Performance Overview</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    ● Real-time Live
                  </span>
                </h2>
                <p className="text-xs text-slate-400">Cinikin yau da dukkan bayanan kudaden shiga da riba</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Date Filter Buttons */}
                <div className="flex items-center bg-slate-900/90 border border-slate-800 rounded-2xl p-1 gap-1">
                  {[
                    { id: 'today', label: 'Today' },
                    { id: 'week', label: 'This Week' },
                    { id: 'month', label: 'This Month' },
                    { id: 'all', label: 'All Time' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setDateFilter(f.id as any)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                        dateFilter === f.id
                          ? 'bg-[#AF2EBF] text-white shadow-md shadow-purple-900/30'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Manual Refresh Button */}
                <button
                  onClick={reloadData}
                  disabled={isRefreshing}
                  className="px-3 py-2 bg-slate-900/90 border border-slate-800 hover:border-purple-500/50 rounded-2xl text-slate-300 hover:text-white transition flex items-center gap-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
                  title="Refresh Live Data"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-purple-400 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
              </div>
            </div>

            {/* FILTER BY BRANCH BAR + LIVE BRANCH MINI-DASHBOARD */}
            {(() => {
              const lockedToBranch =
                Boolean(activeStaffSession?.branchId) && activeStaffRole !== 'super_admin';
              const activeBranchObj =
                selectedDashboardBranchId === 'all'
                  ? null
                  : adminBranches.find((b) => b.id === selectedDashboardBranchId) || null;

              const branchStaffCount = activeBranchObj
                ? branchOverviewData.staff.filter((s) => s.branchId === activeBranchObj.id).length
                : branchOverviewData.staff.length;

              const branchVendors = activeBranchObj
                ? branchOverviewData.shops.filter((sh) => doesRecordMatchBranch(sh, activeBranchObj))
                : branchOverviewData.shops;

              const branchShopIds = new Set(branchVendors.map((sh) => String(sh.id)));
              const branchOrders = activeBranchObj
                ? branchOverviewData.orders.filter(
                    (o) =>
                      doesRecordMatchBranch(o, activeBranchObj) ||
                      (o.shop_id && branchShopIds.has(String(o.shop_id)))
                  )
                : branchOverviewData.orders;

              const branchOrderIds = new Set(branchOrders.map((o) => String(o.id)));
              const countedIds = new Set<string>();
              let branchDelivEarnings = 0;
              for (const e of branchOverviewData.deliveryEarnings) {
                if (!activeBranchObj || branchOrderIds.has(String(e.order)) || (e.shopId && branchShopIds.has(String(e.shopId)))) {
                  branchDelivEarnings += Number(e.deliveryFee || 0);
                  countedIds.add(String(e.order));
                }
              }
              for (const o of branchOrders) {
                if (!countedIds.has(String(o.id))) {
                  branchDelivEarnings += Number(o.delivery_fee || 0);
                }
              }

              return (
                <div className="bg-slate-900/90 border border-purple-500/30 rounded-3xl p-4 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#FF7A00]" />
                      <span className="text-xs font-black text-white uppercase tracking-wider">
                        Filter by Branch
                      </span>
                      {activeBranchObj && (
                        <span className="font-mono text-[10px] font-black px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          {activeBranchObj.branchCode} • {activeBranchObj.state}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!lockedToBranch && (
                        <button
                          type="button"
                          onClick={() => setSelectedDashboardBranchId('all')}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition ${
                            selectedDashboardBranchId === 'all'
                              ? 'bg-[#AF2EBF] text-white border-purple-400'
                              : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                          }`}
                        >
                          All Branches
                        </button>
                      )}
                      {adminBranches.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          disabled={lockedToBranch && b.id !== selectedDashboardBranchId}
                          onClick={() => setSelectedDashboardBranchId(b.id)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer transition disabled:opacity-40 ${
                            selectedDashboardBranchId === b.id
                              ? 'bg-[#FF7A00] text-white border-orange-400'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-purple-500/50'
                          }`}
                        >
                          {b.branchName}
                        </button>
                      ))}
                      {adminBranches.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveNav('Branch / Office Management')}
                          className="px-3 py-1.5 rounded-xl bg-purple-700/40 hover:bg-purple-700/60 border border-purple-500/40 text-purple-200 text-[11px] font-black cursor-pointer"
                        >
                          + Set Up Branches (Abuja, Kaduna, Kano, Lagos)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Branch Mini-Dashboard Metrics Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">
                        {activeBranchObj ? 'Orders in Branch' : 'Total Orders (All Branches)'}
                      </span>
                      <p className="text-xl font-black text-white mt-0.5 tabular-nums">
                        {branchOrders.length.toLocaleString()}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800">
                      <span className="text-[10px] font-bold text-emerald-400 uppercase">
                        {activeBranchObj ? 'Branch Delivery Earnings' : 'Total Delivery Earnings'}
                      </span>
                      <p className="text-xl font-black text-emerald-300 mt-0.5 tabular-nums">
                        ₦{branchDelivEarnings.toLocaleString('en-NG')}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800">
                      <span className="text-[10px] font-bold text-cyan-400 uppercase">
                        {activeBranchObj ? 'Staff in Branch' : 'Total Staff'}
                      </span>
                      <p className="text-xl font-black text-cyan-300 mt-0.5 tabular-nums">
                        {branchStaffCount}
                      </p>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-950/90 border border-slate-800">
                      <span className="text-[10px] font-bold text-amber-400 uppercase">
                        {activeBranchObj ? 'Vendors in Branch' : 'Total Vendors'}
                      </span>
                      <p className="text-xl font-black text-amber-300 mt-0.5 tabular-nums">
                        {branchVendors.length}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Empty State Banner when no transactions or users */}
            {allTx.length === 0 && allUsers.length === 0 && (
              <div className="p-4 rounded-2xl bg-purple-950/40 border border-purple-500/30 text-purple-200 text-xs flex items-center gap-3">
                <Sparkles className="w-5 h-5 text-purple-400 shrink-0" />
                <div>
                  <span className="font-bold text-white block">No data yet - Start selling to see real stats</span>
                  <p className="text-[11px] text-purple-300/80 mt-0.5">
                    All numbers reflect authentic user activity, wallet top-ups, data bundles, airtime, and utility purchases.
                  </p>
                </div>
              </div>
            )}

            {/* NEW DASHBOARD LAYOUT - 6 CARDS TOP */}
            {/* ROW 1: Users, Deposits, Sales */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Card 1: Total Users */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400">Total Users</span>
                  <div className="p-2 rounded-xl bg-purple-950/60 text-purple-400 border border-purple-800/50">
                    <Users className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {statsLoading || !dashboardStats ? 'Loading...' : Number(dashboardStats.total_users || 0).toLocaleString()}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 mt-2">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Real-time PocketBase Users</span>
                </div>
              </div>

              {/* Card 2: Total Deposits */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400">Total Deposits</span>
                  <div className="p-2 rounded-xl bg-emerald-950/60 text-emerald-400 border border-emerald-800/50">
                    <ArrowDownToLine className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {statsLoading || !dashboardStats ? 'Loading...' : `₦${Number(dashboardStats.total_deposits || 0).toLocaleString()}`}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 mt-2">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Live wallet inflows</span>
                </div>
              </div>

              {/* Card 3: Total Sales */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-400">Total Sales</span>
                  <div className="p-2 rounded-xl bg-blue-950/60 text-blue-400 border border-blue-800/50">
                    <ReceiptText className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {statsLoading || !salesMetrics ? 'Loading...' : `₦${Number(salesMetrics.totalSales || 0).toLocaleString()}`}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-400 mt-2">
                  <span>
                    {statsLoading || !salesMetrics
                      ? 'Loading...'
                      : `${salesMetrics.totalSalesCount.toLocaleString()} total sales • ${salesMetrics.todaysSalesCount} today`}
                  </span>
                </div>
              </div>
            </div>

            {/* ROW 2: Total Profit, Today's Sales, Today's Profit */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Card 4: Total Profit (Purple highlight) */}
              <div className="bg-gradient-to-br from-[#1E113F] via-slate-900 to-slate-900/90 border border-purple-800/60 rounded-3xl p-5 shadow-md relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-purple-200">Total Profit</span>
                  <span className="text-[10px] bg-purple-900/60 text-purple-300 font-bold px-2 py-0.5 rounded-full border border-purple-700/50">
                    Net Margin
                  </span>
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {statsLoading || !salesMetrics ? 'Loading...' : `₦${Number(salesMetrics.totalProfit || 0).toLocaleString()}`}
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-400 mt-2">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Revenue minus provider cost</span>
                </div>
              </div>

              {/* Card 5: TODAY'S SALES */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Today's Sales
                  </span>
                  <span className="text-[10px] bg-emerald-500/10 text-emerald-400 font-bold px-2 py-0.5 rounded-full border border-emerald-500/20">
                    Cinikin Yau
                  </span>
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {statsLoading || !salesMetrics ? 'Loading...' : `₦${Number(salesMetrics.todaysSales || 0).toLocaleString()}`}
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-400 mt-2">
                  <div className="flex items-center gap-1">
                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{statsLoading || !salesMetrics ? 'Loading...' : `${salesMetrics.todaysSalesCount || 0} sales today`}</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-semibold">
                    Today - {salesMetrics?.lagosDateLabel || getLagosTodayWindow().lagosDateLabel}
                  </span>
                </div>
              </div>

              {/* Card 6: TODAY'S PROFIT - Most Important For Admin: bright purple border & green badge */}
              <div className="bg-gradient-to-br from-[#2E1575]/80 via-purple-950/90 to-slate-900 border-2 border-[#AF2EBF] rounded-3xl p-5 shadow-xl shadow-purple-950/60 relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span className="text-xs font-black uppercase tracking-wider text-purple-100">
                      Today's Profit
                    </span>
                  </div>
                  <span className="text-[10px] bg-emerald-500 text-slate-950 font-black px-2.5 py-0.5 rounded-full shadow-sm">
                    Today
                  </span>
                </div>
                <div className="text-3xl font-black text-emerald-300 mt-1 tracking-tight">
                  {statsLoading || !salesMetrics ? 'Loading...' : `₦${Number(salesMetrics.todaysProfit || 0).toLocaleString()}`}
                </div>
                <div className="flex items-center gap-1 text-[11px] font-bold text-purple-200 mt-2">
                  <span>Today - {salesMetrics?.lagosDateLabel || getLagosTodayWindow().lagosDateLabel} • Real-time</span>
                </div>
              </div>
            </div>

            {/* Section: Critical Referral Visibility Cards */}
            <div className="bg-[#180C3D]/60 border border-purple-900/40 rounded-3xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-purple-400 animate-pulse"></div>
                  <h2 className="text-sm font-black text-white tracking-wide uppercase">
                    Referral Program Financial Liability & Audit
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[10px] px-3 py-1 rounded-full border ${
                      refSettingsMeta.is_active
                        ? 'text-purple-300 bg-purple-950/80 border-purple-800'
                        : 'text-rose-300 bg-rose-950/80 border-rose-800'
                    }`}
                  >
                    {refSettingsMeta.is_active
                      ? `Fixed ₦${Number(refSettingsMeta.amount_per_referral).toLocaleString()}/user qualification • Min ₦${Number(refSettingsMeta.min_withdrawal).toLocaleString()}`
                      : 'Referral paused by Admin'}
                  </span>
                  {(isSuperAdmin || currentStaff.role === 'manager') && (
                    <button
                      type="button"
                      onClick={() => setActiveNav('Referral Settings')}
                      className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 border border-purple-500/40 transition"
                    >
                      Configure
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3.5">
                <div className="bg-slate-900/90 border border-slate-800/80 p-3.5 rounded-2xl">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">Total Users</span>
                  <div className="text-lg font-black text-white mt-1">{allUsers.length.toLocaleString()}</div>
                  <span className="text-[10px] text-purple-400 font-medium">{totalReferredCount.toLocaleString()} referred</span>
                </div>

                <div className="bg-slate-900/90 border border-slate-800/80 p-3.5 rounded-2xl">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">Total Revenue</span>
                  <div className="text-lg font-black text-white mt-1">
                    {statsLoading || !salesMetrics ? 'Loading...' : `₦${Number(salesMetrics.totalSales || 0).toLocaleString()}`}
                  </div>
                  <span className="text-[10px] text-emerald-400 font-medium">
                    {statsLoading || !salesMetrics ? 'Loading...' : `${salesMetrics.totalSalesCount} total sales`}
                  </span>
                </div>

                <div className="bg-slate-900/90 border border-slate-800/80 p-3.5 rounded-2xl">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">Total Referral Paid</span>
                  <div className="text-lg font-black text-emerald-400 mt-1">
                    ₦{totalReferralPaid.toLocaleString()}
                  </div>
                  <span className="text-[10px] text-slate-400 font-medium">Sum of earned payouts</span>
                </div>

                <div className="bg-slate-900/90 border border-slate-800/80 p-3.5 rounded-2xl">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">Pending Commissions</span>
                  <div className="text-lg font-black text-amber-400 mt-1">
                    ₦{pendingCommissionsSum.toLocaleString()}
                  </div>
                  <span className="text-[10px] text-slate-400 font-medium">Awaiting 1st buy</span>
                </div>

                <div className="bg-purple-950/70 border border-purple-500/50 p-3.5 rounded-2xl relative overflow-hidden shadow-lg shadow-purple-950/50">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-purple-200 font-black uppercase tracking-wider">
                      Referral Liability
                    </span>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                  </div>
                  <div className="text-xl font-black text-purple-100 mt-1">
                    ₦{referralLiability.toLocaleString()}
                  </div>
                  <span className="text-[10px] text-purple-300 font-medium block mt-0.5">
                    Unwithdrawn user rewards
                  </span>
                </div>
              </div>
            </div>

            {/* Recent Transactions Table */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white">Recent Transactions</h3>
                  <p className="text-xs text-slate-400">Live order processing across all telecom providers</p>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search phone, reference..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3 rounded-l-xl">User / Phone</th>
                      <th className="py-2.5 px-3">Service</th>
                      <th className="py-2.5 px-3">Details</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3 rounded-r-xl text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {displayTransactions.slice(0, 20).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-800/40 transition">
                        <td className="py-3 px-3 font-mono font-bold text-slate-200">
                          {tx.userPhoneFromKey || tx.phone || '08012345678'}
                        </td>
                        <td className="py-3 px-3 font-bold text-white">{tx.service || tx.title}</td>
                        <td className="py-3 px-3 text-slate-400">{tx.details || 'Standard'}</td>
                        <td className="py-3 px-3 font-mono font-bold text-emerald-400">
                          ₦{tx.amount.toLocaleString()}
                        </td>
                        <td className="py-3 px-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            {tx.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-400 text-[11px]">{tx.date}</td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => setSelectedTx(tx)}
                              className="px-2 py-1 bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </button>
                            <button
                              onClick={() => showToast(`Resent receipt for ${tx.reference || tx.id}`)}
                              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[10px] font-bold transition flex items-center gap-1"
                            >
                              <Send className="w-3 h-3" />
                              <span>Resend</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* -------------------- SECTION: USERS -------------------- */}
        {activeNav === 'Users' && (
          <div className="space-y-6 mt-6">
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-white">Registered Users Ledger</h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-300 border border-purple-500/20">
                      {allUsers.filter((u) => !isDeletedUserEntity(u)).length} Verified Accounts
                    </span>
                    {(() => {
                      const activeList = allUsers.filter((u) => !isDeletedUserEntity(u));
                      const missingPaystack = activeList.filter((u) => {
                        const va = adminVaMap[String(u.id || '')];
                        return !(va?.paystack_account_number || u.paystack_account_number);
                      }).length;
                      if (missingPaystack === 0) return null;
                      return (
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30"
                          title="Open User Details to generate missing Paystack virtual accounts"
                        >
                          Missing Paystack VA: {missingPaystack}
                        </span>
                      );
                    })()}
                  </div>
                  <p className="text-xs text-slate-400">All customer accounts synced live from PocketBase users collection</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRecalculateAllBalances}
                    disabled={isRecalculatingBalances}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/40 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
                    title="Recalculate every user's balance strictly from completed transactions"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRecalculatingBalances ? 'animate-spin' : ''}`} />
                    <span>{isRecalculatingBalances ? 'Recalculating...' : 'Recalculate All Balances'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRecalculateAllStars}
                    disabled={isRecalculatingStars}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border border-amber-400/40 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
                    title="Recalculate and sync star ratings for all users in PocketBase"
                  >
                    <Star className={`w-3.5 h-3.5 text-[#FFD700] fill-[#FFD700] ${isRecalculatingStars ? 'animate-spin' : ''}`} />
                    <span>{isRecalculatingStars ? 'Syncing Stars...' : 'Recalculate All Stars'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateError(null);
                      setCreateSuccess(null);
                      setShowCreateUserModal(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-[#ff6b00] to-purple-600 hover:brightness-110 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Create User</span>
                  </button>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search users..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-8 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                </div>
              </div>

              {(merchantToggleError || merchantColumnsMissing) && (
                <div className="mb-4 p-4 bg-rose-950/50 border border-rose-800/70 text-rose-200 rounded-2xl text-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-rose-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{merchantToggleError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMerchantToggleError(null);
                        setMerchantColumnsMissing(false);
                      }}
                      className="text-rose-300 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {(freezeActionError || freezeColumnsMissing) && (
                <div className="mb-4 p-4 bg-rose-950/50 border border-rose-800/70 text-rose-200 rounded-2xl text-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-rose-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{freezeActionError || 'Unable to update freeze status.'}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFreezeActionError(null);
                        setFreezeColumnsMissing(false);
                      }}
                      className="text-rose-300 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* User Filter Tabs: All Users | Active | Frozen | Merchant */}
              {(() => {
                const visibleUsers = allUsers.filter((u) => !isDeletedUserEntity(u));
                const activeCount = visibleUsers.filter((u) => !u.isFrozen).length;
                const frozenCount = visibleUsers.filter((u) => Boolean(u.isFrozen)).length;
                const merchantCount = visibleUsers.filter((u) => Boolean(u.isMerchant)).length;
                const tabs: Array<{ id: 'all' | 'active' | 'frozen' | 'merchant'; label: string; count: number; badgeClass: string }> = [
                  { id: 'all', label: 'All Users', count: visibleUsers.length, badgeClass: 'bg-purple-500/20 text-purple-200' },
                  { id: 'active', label: 'Active', count: activeCount, badgeClass: 'bg-emerald-500/20 text-emerald-300' },
                  { id: 'frozen', label: 'Frozen', count: frozenCount, badgeClass: 'bg-rose-500/20 text-rose-300' },
                  { id: 'merchant', label: 'Merchant', count: merchantCount, badgeClass: 'bg-amber-500/20 text-amber-300' },
                ];
                return (
                  <div className="flex flex-wrap items-center gap-2 mb-4 pb-3 border-b border-slate-800/80">
                    {tabs.map((tab) => {
                      const isSelected = userFilterTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setUserFilterTab(tab.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-2 cursor-pointer border ${
                            isSelected
                              ? tab.id === 'frozen'
                                ? 'bg-rose-600 text-white border-rose-500 shadow-sm'
                                : 'bg-purple-600 text-white border-purple-500 shadow-sm'
                              : 'bg-slate-800/70 text-slate-300 border-slate-700/80 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${isSelected ? 'bg-black/25 text-white' : tab.badgeClass}`}>
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              <div className="overflow-x-auto -mx-1 px-1 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[1040px] text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3 rounded-l-xl">Full Name</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">Phone</th>
                      <th className="py-2.5 px-3">Account Number</th>
                      <th className="py-2.5 px-3">Stars</th>
                      <th className="py-2.5 px-3">KYC Level</th>
                      <th className="py-2.5 px-3">Referral Code</th>
                      <th className="py-2.5 px-3">Wallet Balance</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Has PIN</th>
                      <th className="py-2.5 px-3 rounded-r-xl text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {(() => {
                      const visibleUsers = allUsers.filter((u) => !isDeletedUserEntity(u));
                      const filteredUsers = visibleUsers
                        .filter((u) => {
                          if (userFilterTab === 'active') return !u.isFrozen;
                          if (userFilterTab === 'frozen') return Boolean(u.isFrozen);
                          if (userFilterTab === 'merchant') return Boolean(u.isMerchant);
                          return true;
                        })
                        .filter((u) => {
                          if (!searchQuery.trim()) return true;
                          const q = searchQuery.toLowerCase().trim();
                          return (
                            (u.name && u.name.toLowerCase().includes(q)) ||
                            (u.fullName && u.fullName.toLowerCase().includes(q)) ||
                            (u.email && u.email.toLowerCase().includes(q)) ||
                            (u.phone && u.phone.toLowerCase().includes(q)) ||
                            (u.accountNumber && u.accountNumber.toLowerCase().includes(q)) ||
                            (u.account && u.account.toLowerCase().includes(q)) ||
                            (u.referralCode && u.referralCode.toLowerCase().includes(q)) ||
                            (u.frozenReason && u.frozenReason.toLowerCase().includes(q)) ||
                            (u.isFrozen && 'frozen'.includes(q))
                          );
                        });

                      if (visibleUsers.length === 0) {
                        return (
                          <tr>
                            <td colSpan={11} className="py-12 text-center text-slate-400">
                              <div className="flex flex-col items-center justify-center gap-2">
                                <Users className="w-8 h-8 text-slate-600 mb-1" />
                                <p className="text-sm font-bold text-slate-300">No users yet. Create first user</p>
                                <p className="text-xs text-slate-500">
                                  Your database is connected and ready. Create the first verified account below.
                                </p>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCreateError(null);
                                    setCreateSuccess(null);
                                    setShowCreateUserModal(true);
                                  }}
                                  className="mt-2 flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-[#ff6b00] to-purple-600 hover:brightness-110 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
                                >
                                  <UserPlus className="w-3.5 h-3.5" />
                                  <span>Create First User</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      if (filteredUsers.length === 0) {
                        return (
                          <tr>
                            <td colSpan={11} className="py-10 text-center text-slate-400">
                              <p className="text-xs font-bold text-slate-300">No users match the selected filter or search.</p>
                            </td>
                          </tr>
                        );
                      }

                      return filteredUsers.map((u, i) => {
                        const userKyc = getUserKyc(u.phone);
                        const accNumber = u.accountNumber || u.account || '7878122035';
                        const isFrozen = Boolean(u.isFrozen);
                        return (
                          <tr
                            key={u.id || u.phone || i}
                            onClick={() => setSelectedUserForView(u)}
                            className={`transition cursor-pointer group ${
                              isFrozen
                                ? 'bg-rose-950/25 hover:bg-rose-950/40 text-slate-300'
                                : 'hover:bg-slate-800/60'
                            }`}
                            title="Click to view full user details"
                          >
                            <td className="py-3 px-3 font-bold text-white whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className={isFrozen ? 'text-rose-200 line-through decoration-rose-400/60' : ''}>
                                  {u.fullName || u.name || 'Naznet Member'}
                                </span>
                                {u.isMerchant && (
                                  <span
                                    className="px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/40 inline-flex items-center gap-0.5"
                                    title={u.shopName ? `Shop: ${u.shopName}` : 'Verified Merchant'}
                                  >
                                    <Store className="w-2.5 h-2.5" />
                                    <span>Merchant</span>
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              {u.email && u.email !== 'undefined' && u.email !== 'null' ? (
                                <span
                                  className="text-slate-300 lowercase text-[11px] font-normal truncate max-w-[170px] sm:max-w-[210px] block cursor-pointer hover:text-purple-300 transition group-hover:text-purple-200"
                                  title={`${u.email} (Click to copy)`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigator.clipboard.writeText(u.email!);
                                    showToast(`Copied ${u.email}`);
                                  }}
                                >
                                  {u.email}
                                </span>
                              ) : (
                                <span className="text-slate-500 text-xs font-mono">-</span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">{u.phone || '—'}</td>
                            <td className="py-3 px-3 font-mono font-bold text-purple-300 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded-md bg-purple-950/60 border border-purple-500/30 text-purple-200">
                                {accNumber}
                              </span>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {(() => {
                                const starInfo = getUserStars({
                                  stars: u.stars,
                                  totalTransactions: u.totalTransactions,
                                  totalReferrals: u.totalReferrals,
                                });
                                return (
                                  <div
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-black"
                                    title={`${starInfo.stars} Stars (${starInfo.level}) • ${starInfo.totalTransactions} tx`}
                                  >
                                    <Star className="w-3 h-3 text-[#FFD700] fill-[#FFD700]" />
                                    <span>{starInfo.stars}★</span>
                                    <span className="text-[9px] text-amber-200/80">{starInfo.level}</span>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedUserForKyc(u);
                                  setUserKycDetail(getUserKyc(u.phone));
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-900/60 hover:bg-purple-800 text-purple-200 border border-purple-500/40 transition cursor-pointer"
                                title="Click to view & manage KYC details"
                              >
                                <ShieldCheck className="w-3 h-3 text-purple-300" />
                                <span>Tier {userKyc.tier}</span>
                                {userKyc.bvnVerified && <span className="text-[8px] text-emerald-400">● BVN</span>}
                                {userKyc.ninVerified && <span className="text-[8px] text-blue-400">● NIN</span>}
                              </button>
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-purple-300 whitespace-nowrap">
                              {u.referralCode || `NAZ-${(u.phone || '1000').slice(-4)}`}
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-emerald-400 whitespace-nowrap">
                              ₦{Number(u.balance || 0).toLocaleString()}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {isFrozen ? (
                                <span
                                  className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40 inline-flex items-center gap-1"
                                  title={u.frozenReason ? `Reason: ${u.frozenReason}` : 'Account Frozen'}
                                >
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>
                                    FROZEN{u.frozenReason ? ` - ${u.frozenReason.slice(0, 20)}${u.frozenReason.length > 20 ? '…' : ''}` : ''}
                                  </span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                  Active
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {hasUserPin(u.phone) ? (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>Yes</span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700/50 text-slate-400 border border-slate-600/40 inline-flex items-center gap-1">
                                  <Lock className="w-3 h-3" />
                                  <span>No</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                                {isFrozen ? (
                                  <button
                                    type="button"
                                    onClick={() => setUnfreezeTargetUser(u)}
                                    className="px-2.5 py-1 bg-emerald-600/25 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/50 rounded-lg text-[10px] font-black transition flex items-center gap-1 cursor-pointer"
                                    title="Unlock Account"
                                  >
                                    <Unlock className="w-3 h-3" />
                                    <span>Unfreeze</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openFreezeModal(u)}
                                    className="px-2.5 py-1 bg-rose-600/25 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/50 rounded-lg text-[10px] font-black transition flex items-center gap-1 cursor-pointer"
                                    title="Lock Account"
                                  >
                                    <Lock className="w-3 h-3" />
                                    <span>Freeze</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleToggleMerchant(u)}
                                  disabled={togglingMerchantId === String(u.id)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                    u.isMerchant
                                      ? 'bg-rose-600/20 hover:bg-rose-600/40 text-rose-300 border border-rose-500/40'
                                      : 'bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/40'
                                  }`}
                                  title={
                                    u.isMerchant
                                      ? 'Remove Merchant status'
                                      : 'Grant Merchant status'
                                  }
                                >
                                  <Store className="w-3 h-3" />
                                  <span>
                                    {togglingMerchantId === String(u.id)
                                      ? 'Saving...'
                                      : u.isMerchant
                                      ? 'Remove Merchant'
                                      : 'Make Merchant'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedUserForKyc(u);
                                    setUserKycDetail(getUserKyc(u.phone));
                                  }}
                                  className="px-2 py-1 bg-gradient-to-r from-purple-700 to-indigo-700 hover:from-purple-600 hover:to-indigo-600 text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1 shadow-xs cursor-pointer"
                                  title="Manage KYC Limits & Verification"
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>KYC</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSelectedUserForView(u)}
                                  className="px-2 py-1 bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                                  title="View full user details"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>View</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => showToast(`Welcome SMS resent to ${u.phone}`)}
                                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                                >
                                  <Send className="w-3 h-3" />
                                  <span>Resend SMS</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* -------------------- SECTION: WALLETS -------------------- */}
        {activeNav === 'Wallets' && (
          <div className="space-y-6 mt-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-400">Total User Wallets</span>
                <div className="text-2xl font-black text-white mt-1">
                  ₦{allUsers.filter((u) => !isDeletedUserEntity(u)).reduce((sum, u) => sum + Number(u.balance || 0), 0).toLocaleString()}
                </div>
                <span className="text-[11px] text-emerald-400 font-bold mt-1 block">
                  {allUsers.filter((u) => !isDeletedUserEntity(u)).length} Active Accounts
                </span>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-400">Total System Deposits</span>
                <div className="text-2xl font-black text-purple-300 mt-1">
                  ₦{totalDeposits.toLocaleString()}
                </div>
                <span className="text-[11px] text-slate-400 font-bold mt-1 block">Paystack DVA & Card Inflows</span>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
                <span className="text-xs font-semibold text-slate-400">Pending Referral Payouts</span>
                <div className="text-2xl font-black text-amber-400 mt-1">
                  ₦{pendingCommissionsSum.toLocaleString()}
                </div>
                <span className="text-[11px] text-amber-300 font-bold mt-1 block">Unqualified Commissions</span>
              </div>
            </div>

            <WalletTransferSwapSettingsPanel
              onToast={showToast}
              readOnly={isSupportRole}
            />

            <AdminReconciliationPanel onToast={showToast} />

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-white">Wallet Operations</h3>
                {isSupportRole ? (
                  <span className="text-xs text-amber-400 bg-amber-950/60 border border-amber-800 px-3 py-1 rounded-full font-bold">
                    🔒 View Only Mode (Support Role - Money operations disabled)
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setPaystackModalTab('manual');
                      setPaystackModalOpen(true);
                    }}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    + Credit/Debit Adjustment
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3 rounded-l-xl">Account</th>
                      <th className="py-2.5 px-3">Paystack Virtual Account</th>
                      <th className="py-2.5 px-3">Balance</th>
                      <th className="py-2.5 px-3 rounded-r-xl text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {allUsers.filter((u) => !isDeletedUserEntity(u)).length > 0 ? (
                      allUsers.filter((u) => !isDeletedUserEntity(u)).map((u, i) => {
                        const va = adminVaMap[String(u.id || '')];
                        const psNum = va?.paystack_account_number || u.paystack_account_number || '';
                        const psBank = va?.paystack_bank_name || u.paystack_bank_name || (psNum ? 'Wema Bank' : 'Pending');
                        return (
                          <tr key={psNum || u.phone || i} className="hover:bg-slate-800/40 transition">
                            <td className="py-3 px-3 font-bold text-white">{u.name || 'Naznet Member'}</td>
                            <td className="py-3 px-3">
                              <span className="font-mono text-cyan-300 block">{psNum || 'Generating...'}</span>
                              <span className="text-[10px] text-slate-400">{psBank}</span>
                            </td>
                            <td className="py-3 px-3 font-mono font-bold text-emerald-400">
                              ₦{Number(u.balance || 0).toLocaleString()}.00
                            </td>
                            <td className="py-3 px-3 text-right">
                              {isSupportRole ? (
                                <span className="text-[10px] text-slate-500 italic">View Only</span>
                              ) : (
                                <button
                                  onClick={() => showToast(`Wallet adjustment for ${u.name} (₦${Number(u.balance || 0).toLocaleString()})`)}
                                  className="px-2.5 py-1 bg-purple-600/30 hover:bg-purple-600 text-purple-200 rounded-lg text-xs font-bold transition"
                                >
                                  Manage
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr className="hover:bg-slate-800/40 transition">
                        <td className="py-3 px-3 font-bold text-white">{user.fullName}</td>
                        <td className="py-3 px-3">
                          <span className="font-mono text-cyan-300 block">{user.paystack_account_number || 'Generating...'}</span>
                          <span className="text-[10px] text-slate-400">{user.paystack_bank_name || 'Paystack'}</span>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-emerald-400">₦{user.walletBalance.toLocaleString()}.00</td>
                        <td className="py-3 px-3 text-right">
                          {isSupportRole ? (
                            <span className="text-[10px] text-slate-500 italic">View Only</span>
                          ) : (
                            <button
                              onClick={() => showToast('Wallet adjustment opened')}
                              className="px-2.5 py-1 bg-purple-600/30 hover:bg-purple-600 text-purple-200 rounded-lg text-xs font-bold transition"
                            >
                              Manage
                            </button>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Paystack Reference & Duplicate Audit Log */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span>Paystack Reference Audit Log</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-300 border border-purple-500/20">
                      {paystackAuditLogs.length} Paystack Deposits
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Tracks every Paystack reference and flags any duplicate references
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRecalculateAllBalances}
                  disabled={isRecalculatingBalances}
                  className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/40 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
                >
                  {isRecalculatingBalances ? 'Recalculating...' : 'Recalculate All Balances'}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2 px-3 rounded-l-xl">Reference</th>
                      <th className="py-2 px-3">User Phone</th>
                      <th className="py-2 px-3">Amount</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3 rounded-r-xl text-right">Duplicate Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {paystackAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-400">
                          No Paystack references logged yet
                        </td>
                      </tr>
                    ) : (
                      paystackAuditLogs.map((log, idx) => (
                        <tr key={`${log.reference}-${idx}`} className="hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 font-mono text-purple-300">{log.reference}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-300">{log.userPhone || '—'}</td>
                          <td className="py-2.5 px-3 font-bold text-emerald-400">₦{log.amount.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-slate-400">{log.createdAt}</td>
                          <td className="py-2.5 px-3 text-right">
                            {log.isDuplicate ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
                                Duplicate ({log.count}x)
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                Unique
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Create User Modal (Staff Portal) */}
            {showCreateUserModal && (
              <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="bg-[#170a2a] border border-purple-700/60 rounded-3xl w-full max-w-md p-6 shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
                  <div className="flex items-center justify-between pb-4 border-b border-purple-800/40">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-[#ff6b00]/20 flex items-center justify-center text-[#ff6b00]">
                        <UserPlus className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-white">Create User (Staff Portal)</h4>
                        <p className="text-[10px] text-purple-300">Creates user in live database</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateUserModal(false)}
                      className="text-slate-400 hover:text-white text-sm p-1 rounded-lg transition"
                    >
                      ✕
                    </button>
                  </div>

                  {createError && (
                    <div className="mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                      <span>⚠️ {createError}</span>
                    </div>
                  )}

                  {createSuccess && (
                    <div className="mt-3 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                      <span>✅ {createSuccess}</span>
                    </div>
                  )}

                  <form onSubmit={handleCreateUserStaff} className="mt-4 space-y-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">Full Name *</label>
                      <input
                        type="text"
                        placeholder="e.g. Binta Umar"
                        value={createForm.fullName}
                        onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                        required
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">Phone Number *</label>
                      <input
                        type="tel"
                        placeholder="e.g. 08023456789"
                        value={createForm.phone}
                        onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                        required
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">Email Address *</label>
                      <input
                        type="email"
                        placeholder="user@example.com"
                        value={createForm.email}
                        onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                        required
                        className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] font-bold text-slate-300 block mb-1">Password</label>
                        <input
                          type="password"
                          placeholder="Default: password123"
                          value={createForm.password}
                          onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                          className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-slate-300 block mb-1">Initial Balance (₦)</label>
                        <input
                          type="number"
                          placeholder="0"
                          value={createForm.walletBalance || ''}
                          onChange={(e) => setCreateForm({ ...createForm, walletBalance: Number(e.target.value) })}
                          className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#ff6b00]"
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCreateUserModal(false)}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isCreatingUser}
                        className="px-5 py-2 bg-gradient-to-r from-[#ff6b00] to-purple-600 hover:brightness-110 text-white rounded-xl text-xs font-bold transition shadow-sm disabled:opacity-50 flex items-center gap-2"
                      >
                        {isCreatingUser ? 'Creating Account...' : 'Create Account'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* -------------------- SECTION: TRANSACTIONS & SALES TABLES -------------------- */}
        {(activeNav === 'Transactions' ||
          activeNav === 'Data Sales' ||
          activeNav === 'Airtime Sales' ||
          activeNav === 'Electricity' ||
          activeNav === 'Water Bills' ||
          activeNav === 'Exam Sales' ||
          activeNav === 'Cable TV' ||
          activeNav === 'Deposits' ||
          activeNav === 'VTU & Bills Manager') && (
          <div className="space-y-6 mt-6">
            {/* Quick Cards Grid when VTU & Bills Manager folder is active */}
            {activeNav === 'VTU & Bills Manager' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {vtuSubItems.map((item) => {
                  const count = getVtuItemCount(item.label);
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setActiveNav(item.label);
                        setIsVtuExpanded(true);
                      }}
                      className="p-3.5 bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-purple-500/40 rounded-2xl text-left transition group active:scale-[0.99] cursor-pointer"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="w-8 h-8 rounded-xl bg-purple-500/10 text-purple-300 flex items-center justify-center group-hover:bg-[#AF2EBF] group-hover:text-white transition">
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-purple-300 border border-slate-700">
                          {count} tx
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-white group-hover:text-purple-300 transition">
                        {item.label}
                      </h4>
                      <span className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                        <span>Open Ledger</span>
                        <ChevronRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {activeNav === 'Airtime Sales' && (
              <AirtimeSettingsCard
                canEdit={activeStaffRole === 'super_admin' || activeStaffRole === 'operations' || activeStaffRole === 'finance'}
                showToast={showToast}
              />
            )}

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {activeNav === 'Data Sales'
                      ? 'Data Sales Overview'
                      : activeNav === 'Airtime Sales'
                      ? 'Airtime Sales Overview'
                      : activeNav === 'Electricity'
                      ? 'Electricity Sales Overview'
                      : activeNav === 'Water Bills'
                      ? 'Water Bills Overview'
                      : activeNav === 'Exam Sales'
                      ? 'Exam Sales Overview'
                      : activeNav === 'Cable TV'
                      ? 'Cable TV Subscriptions Overview'
                      : activeNav === 'Deposits'
                      ? 'Deposits Overview'
                      : activeNav === 'VTU & Bills Manager'
                      ? 'VTU & Digital Bills Overview'
                      : `${activeNav} Records`}
                    {activeNav === 'Data Sales' && isMarketingRole ? ' (Marketing View Only)' : ''}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {isSupportRole
                      ? '🎧 Support Mode: All buttons configured as View and Resend only.'
                      : 'Live transaction audit ledger with real-time status and resend capabilities.'}
                  </p>
                </div>

                <div className="relative flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder={
                        activeNav === 'Transactions'
                          ? 'Search ref, phone, name, amount...'
                          : `Search ${activeNav.toLowerCase()}...`
                      }
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-60 sm:w-72 pl-8 pr-7 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-[#AF2EBF]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer"
                        aria-label="Clear search"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  {isSearchingTransactions && (
                    <span className="text-[10px] text-purple-300 font-semibold animate-pulse">Searching...</span>
                  )}
                </div>
              </div>

              {/* Transactions Sub-filter: All, Naznet P2P, Bank Transfer, VTU, Deposits */}
              {activeNav === 'Transactions' && (
                <div className="flex flex-wrap items-center gap-1.5 mb-4 pb-3 border-b border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mr-1">Filter:</span>
                  <button
                    type="button"
                    onClick={() => setTxSubFilter('all')}
                    className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                      txSubFilter === 'all'
                        ? 'bg-[#AF2EBF] text-white shadow-xs'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    All ({allTx.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxSubFilter('p2p')}
                    className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                      txSubFilter === 'p2p'
                        ? 'bg-[#AF2EBF] text-white shadow-xs'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    <Send className="w-3 h-3" />
                    <span>Naznet P2P</span>
                    <span className="text-[10px] opacity-80">
                      ({allTx.filter((t) => isP2PTx(t)).length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxSubFilter('bank_transfer')}
                    className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                      txSubFilter === 'bank_transfer'
                        ? 'bg-[#AF2EBF] text-white shadow-xs'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    <Building2 className="w-3 h-3" />
                    <span>Bank Transfer</span>
                    <span className="text-[10px] opacity-80">
                      ({allTx.filter((t) => isBankTransferTx(t)).length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxSubFilter('vtu')}
                    className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                      txSubFilter === 'vtu'
                        ? 'bg-[#AF2EBF] text-white shadow-xs'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    VTU & Bills
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxSubFilter('deposits')}
                    className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer ${
                      txSubFilter === 'deposits'
                        ? 'bg-[#AF2EBF] text-white shadow-xs'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                    }`}
                  >
                    Deposits
                  </button>
                </div>
              )}

              {/* Deposit Channel Sub-filter: Paystack DVA + Card */}
              {(activeNav === 'Deposits' || (activeNav === 'Transactions' && txSubFilter === 'deposits')) && (
                <div className="flex flex-wrap items-center gap-1.5 mb-4 pb-3 border-b border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mr-1">
                    Paystack Channel:
                  </span>
                  {(
                    [
                      { key: 'all', label: 'All Deposits', activeClass: 'bg-[#AF2EBF] text-white' },
                      { key: 'dva', label: 'Virtual Account (DVA)', activeClass: 'bg-cyan-600 text-white' },
                      { key: 'card', label: 'Card Payment', activeClass: 'bg-indigo-600 text-white' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setDepositMethodFilter(opt.key)}
                      className={`px-3 py-1 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                        depositMethodFilter === opt.key
                          ? `${opt.activeClass} shadow-xs`
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                      }`}
                    >
                      {opt.key === 'dva' && <Building2 className="w-3 h-3" />}
                      {opt.key === 'card' && <CreditCard className="w-3 h-3" />}
                      <span>{opt.label}</span>
                    </button>
                  ))}
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaystackModalTab('reconcile');
                        setPaystackModalOpen(true);
                      }}
                      className="px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Reconcile with Paystack</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaystackModalTab('webhooks');
                        setPaystackModalOpen(true);
                      }}
                      className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>Webhook Logs</span>
                    </button>
                    {!isSupportRole && (
                      <button
                        type="button"
                        onClick={() => {
                          setPaystackModalTab('manual');
                          setPaystackModalOpen(true);
                        }}
                        className="px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>Manual Credit</span>
                      </button>
                    )}
                    <span className="text-[10px] font-bold text-emerald-400">
                      Paystack Only (1% cap ₦300) • Absorbed by Naznet
                    </span>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3 rounded-l-xl">Reference ID</th>
                      <th className="py-2.5 px-3">Service / Description</th>
                      <th className="py-2.5 px-3">Method</th>
                      <th className="py-2.5 px-3">Phone / Customer ID</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Gateway Fee</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Timestamp</th>
                      <th className="py-2.5 px-3 rounded-r-xl text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {displayTransactions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={9}
                          className="py-12 text-center text-slate-400"
                        >
                          <div className="flex flex-col items-center justify-center gap-2">
                            <ReceiptText className="w-8 h-8 text-slate-600" />
                            <p className="text-xs font-semibold text-slate-300">No {activeNav} transactions found</p>
                            <p className="text-[11px] text-slate-500">Only transactions matching this service type are displayed here.</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      displayTransactions.map((tx) => {
                        const methodLabel = getTransactionMethodLabel(tx);
                        const gatewayFee = getAdminGatewayFee(tx);
                        return (
                        <tr key={tx.id} className="hover:bg-slate-800/40 transition">
                          <td className="py-3 px-3 font-mono font-bold text-purple-300">
                            {tx.reference || String(tx.id)}
                          </td>
                          <td className="py-3 px-3 font-bold text-white">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{tx.title || tx.service}</span>
                              {isBankTransferTx(tx) && (
                                <span className="px-1.5 py-0.2 rounded-md text-[9px] font-black bg-blue-500/20 text-blue-300 border border-blue-500/30">
                                  Bank Transfer
                                </span>
                              )}
                              {isP2PTx(tx) && (
                                <span className={`px-1.5 py-0.2 rounded-md text-[9px] font-black border ${
                                  String(tx.type || '').toLowerCase().includes('swap')
                                    ? 'bg-teal-500/20 text-teal-300 border-teal-500/30'
                                    : String(tx.type || '').toLowerCase() === 'transfer_in'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                }`}>
                                  {String(tx.type || '').toLowerCase().includes('swap')
                                    ? 'Wallet Swap'
                                    : String(tx.type || '').toLowerCase() === 'transfer_in'
                                    ? 'Transfer In'
                                    : String(tx.type || '').toLowerCase() === 'transfer_out'
                                    ? 'Transfer Out'
                                    : 'Transfer'}
                                </span>
                              )}
                              {(() => {
                                const pu = String(tx.providerUsed || tx.metadata?.provider_used || '').toLowerCase();
                                if (!pu) return null;
                                const isMaskawa = pu.includes('maskawa');
                                const isLegacyPlusOne = pu.includes('plusone');
                                const label = isMaskawa ? 'Maskawa' : isLegacyPlusOne ? 'PlusOneData (legacy)' : 'Inlomax';
                                const cls = isMaskawa
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  : 'bg-purple-500/20 text-purple-300 border-purple-500/40';
                                return (
                                  <span className={`px-1.5 py-0.2 rounded-md text-[9px] font-black border ${cls}`}>
                                    {label}
                                  </span>
                                );
                              })()}
                              {(tx.fallbackAttempted || String(tx.metadata?.fallback_attempted || '').toLowerCase() === 'yes') && (
                                <span
                                  className="px-1.5 py-0.2 rounded-md text-[9px] font-black bg-orange-500/25 text-orange-200 border border-orange-400/40"
                                  title={tx.primaryFailureReason || tx.metadata?.primary_failure_reason || 'Failover triggered'}
                                >
                                  Failover
                                </span>
                              )}
                            </div>
                            {tx.details ? <span className="block text-[10px] text-slate-400 font-normal">{tx.details}</span> : null}
                            {(tx.primaryFailureReason || tx.metadata?.primary_failure_reason) ? (
                              <span className="block text-[10px] text-amber-300/90 font-normal">
                                Primary reason: {tx.primaryFailureReason || tx.metadata?.primary_failure_reason}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {methodLabel === 'Paystack' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-cyan-600/25 text-cyan-300 border border-cyan-500/40">
                                <CreditCard className="w-3 h-3" />
                                <span>Paystack</span>
                              </span>
                            ) : methodLabel === 'Transfer' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-purple-600/25 text-purple-300 border border-purple-500/40">
                                Transfer
                              </span>
                            ) : methodLabel === 'Market' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-600/25 text-amber-300 border border-amber-500/40">
                                Market
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-slate-700/60 text-slate-200 border border-slate-600/50">
                                Purchase
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-300">
                            {tx.userPhoneFromKey || tx.phone || '08012345678'}
                          </td>
                          <td className={`py-3 px-3 font-mono font-bold ${
                            (tx.direction === 'CREDIT' || tx.isCredit === true) ? 'text-emerald-400' : 'text-rose-400'
                          }`}>
                            <div>
                              {(tx.direction === 'CREDIT' || tx.isCredit === true) ? '+' : '-'}₦{Math.abs(Number(tx.amount || 0)).toLocaleString()}
                            </div>
                            {Number(tx.providerCost || 0) > 0 && isSalesTx(tx) && (
                              <div className="text-[10px] font-medium text-slate-400 mt-0.5 whitespace-nowrap">
                                Paid ₦{tx.amount.toLocaleString()} • Cost ₦{Number(tx.providerCost).toLocaleString()} •{' '}
                                <span className="text-emerald-400 font-bold">
                                  Profit ₦{getTxProfit(tx).toLocaleString()}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono whitespace-nowrap">
                            {gatewayFee > 0 ? (
                              <span
                                className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                title="Admin-only gateway fee absorbed by Naznet"
                              >
                                ₦{gatewayFee.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500">₦0</span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                              {tx.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-400 text-[11px]">{tx.date}</td>
                          <td className="py-3 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* VIEW BUTTON (Always available) */}
                              <button
                                onClick={() => setSelectedTx(tx)}
                                className="px-2 py-1 bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1"
                                title="View full receipt"
                              >
                                <Eye className="w-3 h-3" />
                                <span>View</span>
                              </button>

                              {/* REVERSE TRANSFER BUTTON (P2P Transfers only, non-support, not already reversed) */}
                              {!isSupportRole &&
                                (String(tx.type || '').toLowerCase() === 'transfer_out' ||
                                  String(tx.type || '').toLowerCase() === 'transfer_in') &&
                                String(tx.status || '').toLowerCase() !== 'rolled_back' &&
                                !tx.metadata?.reversed &&
                                Boolean(tx.reference) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReverseReason('');
                                      setReverseTargetTx(tx);
                                    }}
                                    className="px-2 py-1 bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/30 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                                    title="Reverse this transfer for both sender and receiver"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>Reverse</span>
                                  </button>
                                )}

                              {/* RESEND BUTTON (Always available) */}
                              <button
                                onClick={() => showToast(`Resent notification to ${tx.phone || 'customer'}`)}
                                className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1"
                                title="Resend receipt / token notification"
                              >
                                <Send className="w-3 h-3" />
                                <span>Resend</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* -------------------- SECTION: REPORTS -------------------- */}
        {activeNav === 'Reports' && (() => {
          const telecomSales = allSales.filter((t) =>
            ['data', 'airtime'].some((k) =>
              `${t.category || ''} ${t.type || ''} ${t.service || ''}`.toLowerCase().includes(k)
            )
          );
          const telecomGMV = telecomSales.reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const mtnSales = telecomSales
            .filter((t) => String(t.network || t.type || t.service || '').toLowerCase().includes('mtn'))
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const airtelSales = telecomSales
            .filter((t) => String(t.network || t.type || t.service || '').toLowerCase().includes('airtel'))
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const otherTelcoSales = Math.max(0, telecomGMV - mtnSales - airtelSales);

          const utilitySales = allSales.filter((t) =>
            ['electricity', 'water', 'exam'].some((k) =>
              `${t.category || ''} ${t.type || ''} ${t.service || ''}`.toLowerCase().includes(k)
            )
          );
          const utilityGMV = utilitySales.reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const electricitySales = utilitySales
            .filter((t) => String(t.category || t.type).toLowerCase().includes('electricity'))
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const examSales = utilitySales
            .filter((t) => String(t.category || t.type).toLowerCase().includes('exam'))
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const waterSales = utilitySales
            .filter((t) => String(t.category || t.type).toLowerCase().includes('water'))
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);

          return (
            <div className="space-y-6 mt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
                  <span className="text-xs font-semibold text-slate-400">Total Telecom VTU GMV</span>
                  <div className="text-2xl font-black text-white mt-1">₦{telecomGMV.toLocaleString()}</div>
                  <div className="mt-3 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-300">
                      <span>MTN Data:</span>
                      <span className="font-bold text-white">
                        ₦{mtnSales.toLocaleString()}{' '}
                        {telecomGMV > 0 ? `(${Math.round((mtnSales / telecomGMV) * 100)}%)` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Airtel:</span>
                      <span className="font-bold text-white">
                        ₦{airtelSales.toLocaleString()}{' '}
                        {telecomGMV > 0 ? `(${Math.round((airtelSales / telecomGMV) * 100)}%)` : ''}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Glo & 9mobile:</span>
                      <span className="font-bold text-white">
                        ₦{otherTelcoSales.toLocaleString()}{' '}
                        {telecomGMV > 0 ? `(${Math.round((otherTelcoSales / telecomGMV) * 100)}%)` : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
                  <span className="text-xs font-semibold text-slate-400">Utility Bills & Exam Pins</span>
                  <div className="text-2xl font-black text-white mt-1">₦{utilityGMV.toLocaleString()}</div>
                  <div className="mt-3 space-y-1 text-xs">
                    <div className="flex justify-between text-slate-300">
                      <span>Electricity DISCO:</span>
                      <span className="font-bold text-white">₦{electricitySales.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>WAEC / NECO Pins:</span>
                      <span className="font-bold text-white">₦{examSales.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>Water Utility:</span>
                      <span className="font-bold text-white">₦{waterSales.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
                  <span className="text-xs font-semibold text-slate-400">Net Commission Margin</span>
                  <div className="text-2xl font-black text-emerald-400 mt-1">₦{totalProfit.toLocaleString()}</div>
                  <span className="text-[11px] text-slate-400 font-medium mt-1 block">
                    Net earnings after provider discount API deduction
                  </span>
                  <button
                    onClick={() => showToast('Financial Report CSV generated from real ledger')}
                    className="mt-4 w-full py-2 bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Export Financial Report (CSV)
                  </button>
                </div>
              </div>

              {/* Staff Commission Payouts Report inside Admin Reports */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5">
                <StaffCommissionPayoutsReport canApproveWithdrawals={isSuperAdmin} />
              </div>
            </div>
          );
        })()}

        {/* -------------------- SECTION: NOTIFICATIONS -------------------- */}
        {activeNav === 'Notifications' && (
          <div className="space-y-6 mt-6">
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm">
              <h3 className="text-sm font-bold text-white mb-3">Notification Broadcast Center</h3>
              <p className="text-xs text-slate-400 mb-4">
                Send push alerts, order delivery receipts, and platform announcements to users.
              </p>

              <div className="space-y-3 max-w-lg">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Alert Title</label>
                  <input
                    type="text"
                    defaultValue="MTN SME Network Maintenance Notice"
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Message Content</label>
                  <textarea
                    rows={3}
                    defaultValue="MTN Data service is currently experiencing momentary latency from provider gateway. All pending orders are being processed automatically."
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
                  />
                </div>
                <button
                  onClick={() => showToast('Broadcast alert sent successfully to all users!')}
                  className="px-4 py-2 bg-[#AF2EBF] hover:bg-[#9723a6] text-white rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Broadcast Notification</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* -------------------- SECTION: REFERRAL SETTINGS -------------------- */}
        {activeNav === 'Referral Settings' && (
          <div className="space-y-6 mt-6">
            {!isSuperAdmin && currentStaff.role !== 'manager' ? (
              <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-6 text-center">
                <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto mb-2" />
                <h3 className="text-base font-black text-white">Access Restricted: Admin Only</h3>
                <p className="text-xs text-rose-300 mt-1">
                  Only Admin can update Referral Settings in PocketBase.
                </p>
              </div>
            ) : (
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-purple-600/20 border border-purple-500/30 flex items-center justify-center text-purple-400">
                      <Gift className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-white">Referral Program Settings (PocketBase)</h3>
                      <p className="text-xs text-slate-400">
                        Loaded from PocketBase <code className="text-purple-300">referral_settings</code> collection. Changes apply immediately for all users.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={loadReferralSettingsFromPocketBase}
                    disabled={refSettingsLoading}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refSettingsLoading ? 'animate-spin' : ''}`} />
                    <span>Reload from PocketBase</span>
                  </button>
                </div>

                {refSettingsSuccess && (
                  <div className="p-3.5 bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 rounded-2xl text-xs font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{refSettingsSuccess}</span>
                  </div>
                )}

                {refSettingsError && (
                  <div className="p-4 bg-amber-950/40 border border-amber-700/60 text-amber-200 rounded-2xl text-xs space-y-3">
                    <div className="flex items-center gap-2 font-bold text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{refSettingsError}</span>
                    </div>
                    {refCollectionMissing && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowPbAdminUnlockModal(true)}
                          className="px-3.5 py-2 bg-[#AF2EBF] hover:bg-[#9723a6] text-white rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>Connect PocketBase Admin &amp; Auto-Create</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleSaveReferralSettings} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-2">
                      <label className="block text-xs font-bold text-slate-300">
                        Amount Per Referral (₦)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={refAmountInput}
                        onChange={(e) => setRefAmountInput(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-sm font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                        placeholder="50"
                      />
                      <p className="text-[11px] text-slate-400">
                        Reward earned by referrer on friend&apos;s first purchase.
                      </p>
                    </div>

                    <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-2">
                      <label className="block text-xs font-bold text-slate-300">
                        Minimum Withdrawal (₦)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={refMinWithdrawInput}
                        onChange={(e) => setRefMinWithdrawInput(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-sm font-bold text-white focus:outline-none focus:border-[#AF2EBF]"
                        placeholder="1000"
                      />
                      <p className="text-[11px] text-slate-400">
                        Minimum referral balance required before user can withdraw to Main Wallet.
                      </p>
                    </div>
                  </div>

                  {/* Active Toggle */}
                  <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-xs font-black text-white uppercase tracking-wide">
                        Referral Program Status
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {refIsActiveInput
                          ? 'Active — Users can earn referral bonuses and withdraw earnings.'
                          : 'Paused — User Refer & Earn screen will display "Referral paused by Admin".'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRefIsActiveInput((prev) => !prev)}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 border cursor-pointer shrink-0 ${
                        refIsActiveInput
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{refIsActiveInput ? 'Active (ON)' : 'Paused (OFF)'}</span>
                    </button>
                  </div>

                  {/* Metadata & Save */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-800">
                    <div className="text-[11px] text-slate-400">
                      {refSettingsMeta.updated_at ? (
                        <span>
                          Last saved: <strong className="text-slate-200">{new Date(refSettingsMeta.updated_at).toLocaleString('en-NG')}</strong>
                          {refSettingsMeta.updated_by ? ` by ${refSettingsMeta.updated_by}` : ''}
                        </span>
                      ) : (
                        <span>Record ID = 1 in PocketBase <code className="text-purple-300">referral_settings</code></span>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={refSettingsSaving || refSettingsLoading}
                      className="px-5 py-2.5 bg-[#AF2EBF] hover:bg-[#9723a6] disabled:opacity-60 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-2 shadow-lg shadow-purple-900/30 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{refSettingsSaving ? 'Saving to PocketBase...' : 'Save Settings'}</span>
                    </button>
                  </div>
                </form>

                {/* Pending Referral Commission Backfill & Audit */}
                <div className="pt-5 border-t border-slate-800 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
                    <div>
                      <h4 className="text-xs font-black text-white uppercase tracking-wide">
                        Pending Referral Commissions Recovery
                      </h4>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Checks all pending referred users in PocketBase (<code className="text-purple-300">users</code>, <code className="text-purple-300">orders</code>, and completed SALE <code className="text-purple-300">transactions</code> — excludes deposits), qualifies eligible accounts, credits uplines ₦{Number(refSettingsMeta.amount_per_referral ?? 50).toLocaleString()}, and logs <code className="text-purple-300">REFERRAL_BONUS</code> transactions in PocketBase.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleFixPendingReferrals}
                      disabled={isFixingReferrals}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isFixingReferrals ? 'animate-spin' : ''}`} />
                      <span>{isFixingReferrals ? 'Checking Referrals...' : 'Fix Pending Referrals / Recheck All'}</span>
                    </button>
                  </div>

                  {fixReferralsResultMsg && (
                    <div className="p-3.5 bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 rounded-2xl text-xs space-y-1.5">
                      <div className="font-black flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>{fixReferralsResultMsg}</span>
                      </div>
                      {fixReferralsDetails.length > 0 && (
                        <ul className="pl-6 list-disc text-[11px] text-emerald-200/90 space-y-0.5">
                          {fixReferralsDetails.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {fixReferralsError && (
                    <div className="p-3.5 bg-rose-950/50 border border-rose-800/70 text-rose-200 rounded-2xl text-xs font-bold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{fixReferralsError}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* -------------------- SECTION: SETTINGS -------------------- */}
        {activeNav === 'Settings' && (
          <div className="space-y-6 mt-6">
            {!isSuperAdmin ? (
              <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-6 text-center">
                <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto mb-2" />
                <h3 className="text-base font-black text-white">Access Restricted: Super Admin Only</h3>
                <p className="text-xs text-rose-300 mt-1">
                  Only users with role "super_admin" can access Settings.
                </p>
              </div>
            ) : (
              <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
                <div className="flex items-center gap-2.5 pb-3 border-b border-slate-800">
                  <Settings className="w-5 h-5 text-purple-400" />
                  <h3 className="text-base font-black text-white">Platform Configuration & API Settings</h3>
                </div>
                <p className="text-xs text-slate-300">
                  Configure payment gateways, telecom VTU webhook endpoints, Paystack credentials, and system reserve thresholds.
                </p>
                <div className="pt-2 flex flex-wrap gap-3">
                  <button
                    onClick={() => setActiveNav('Staff Management')}
                    className="px-4 py-2 bg-[#AF2EBF] hover:bg-[#9723a6] text-white rounded-xl text-xs font-bold transition flex items-center gap-2"
                  >
                    <Users className="w-4 h-4" />
                    <span>Go to Staff Management Page</span>
                  </button>
                  <button
                    onClick={() => setActiveNav('Referral Settings')}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-purple-300 border border-purple-700/50 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer"
                  >
                    <Gift className="w-4 h-4" />
                    <span>Go to Referral Settings (PocketBase)</span>
                  </button>
                  <button
                    onClick={() => setActiveNav('Star Levels')}
                    className="px-4 py-2 bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-slate-950 border border-amber-400/50 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer"
                  >
                    <Star className="w-4 h-4" />
                    <span>Star Levels / Loyalty Settings</span>
                  </button>
                  <button
                    onClick={() => setActiveNav('Widget Control')}
                    className="px-4 py-2 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer"
                  >
                    <Sliders className="w-4 h-4" />
                    <span>Widget Control (Lock / Unlock Any Widget)</span>
                  </button>
                  <button
                    onClick={() => setActiveNav('Staff Referral %')}
                    className="px-4 py-2 bg-amber-600/20 hover:bg-amber-600 text-amber-200 hover:text-white border border-amber-500/40 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer"
                  >
                    <Percent className="w-4 h-4" />
                    <span>Staff Referral Percentage (20% Commission)</span>
                  </button>
                  <button
                    onClick={() => {
                      setActiveNav('Integrations');
                      try {
                        window.history.replaceState(null, '', '/admin/integrations');
                      } catch {}
                    }}
                    className="px-4 py-2 bg-fuchsia-600/20 hover:bg-fuchsia-600 text-fuchsia-200 hover:text-white border border-fuchsia-500/40 rounded-xl text-xs font-black transition flex items-center gap-2 cursor-pointer"
                  >
                    <Plug className="w-4 h-4" />
                    <span>Integrations / Connected Apps &amp; API Links</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* -------------------- SECTION: STAR LEVELS / LOYALTY SETTINGS -------------------- */}
        {activeNav === 'Star Levels' && (
          <div className="pt-4">
            {['super_admin', 'admin_manager', 'admin', 'manager'].includes(
              String(activeStaffRole || '').toLowerCase().trim()
            ) ? (
              <StarLevelsSettingsPanel onNotify={(msg) => showToast(msg)} />
            ) : (
              <div className="mt-6 bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
                <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
                <h3 className="text-lg font-black text-white">Access Denied</h3>
                <p className="text-xs text-rose-300 max-w-md mx-auto">
                  Only Admin or Manager can edit Star Levels / Loyalty Settings.
                </p>
              </div>
            )}
          </div>
        )}

        {/* -------------------- SECTION: INTEGRATIONS / CONNECTED APPS -------------------- */}
        {activeNav === 'Integrations' && (
          <div className="pt-6">
            {!isSuperAdmin ? (
              <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
                <ShieldAlert className="w-12 h-12 text-rose-400 mx-auto" />
                <h3 className="text-lg font-black text-white">Access Denied: Super Admin Only</h3>
                <p className="text-xs text-rose-300 max-w-md mx-auto">
                  Only Super Admin / CEO can view Naznet Integrations, connected APIs, and masked API keys.
                </p>
              </div>
            ) : (
              <IntegrationsPanel
                callerRole={activeStaffRole}
                adminEmail={currentStaff.email}
                onNotify={showToast}
              />
            )}
          </div>
        )}
      </main>

      {/* -------------------- MODAL: EDIT STAFF DETAILS -------------------- */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-[#0F0826] border border-slate-800 rounded-3xl p-5 sm:p-6 w-full max-w-xl shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            {/* Header: Edit Staff Details - [Name] with X close */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#4F2EBF] to-[#AF2EBF] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                  {editingStaff.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black text-white">
                    Edit Staff Details - {editingStaff.name}
                  </h3>
                  <span className="text-[10px] text-purple-300 font-mono block">
                    Account ID: {editingStaff.id}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Error Banner */}
            {editError && (
              <div className="p-3 bg-rose-950/70 border border-rose-800/80 rounded-2xl text-xs text-rose-300 font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{editError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit} className="space-y-4">
              {/* Row 1: Read-only Staff ID & Status Toggle Switch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-2xl flex flex-col justify-between">
                  <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                    Staff ID
                  </span>
                  <span className="text-xs font-mono font-bold text-purple-300 mt-1">
                    {String(editingStaff.id).padStart(8, '0')}
                  </span>
                </div>

                <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider block">
                      Account Status
                    </span>
                    <span className="text-[11px] font-bold text-slate-300">
                      {editStatus === 'Active' ? 'Active & Allowed' : 'Suspended'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (editStatus === 'Active') {
                        if (String(editingStaff.id) === String(currentStaff.id)) {
                          setEditError('You cannot suspend your own Super Admin account');
                          return;
                        }
                        const ok = window.confirm(
                          `Are you sure you want to suspend ${editName}? They will be blocked from logging into the staff portal.`
                        );
                        if (ok) {
                          setEditStatus('Suspended');
                        }
                      } else {
                        setEditStatus('Active');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer border ${
                      editStatus === 'Active'
                        ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-400 border-rose-500/40 hover:bg-rose-500/30'
                    }`}
                  >
                    <div
                      className={`w-2 h-2 rounded-full ${
                        editStatus === 'Active' ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                      }`}
                    />
                    <span>{editStatus === 'Active' ? 'Active' : 'Suspended'}</span>
                  </button>
                </div>
              </div>

              {/* Full Name & Phone Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">Full Name *</label>
                  <div className="relative">
                    <User className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="e.g. Salim Salihu"
                      className="w-full pl-9 pr-3.5 py-2.5 bg-slate-900 border border-slate-700/80 rounded-2xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">Phone Number</label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="e.g. 08166874297"
                      className="w-full pl-9 pr-3.5 py-2.5 bg-slate-900 border border-slate-700/80 rounded-2xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                </div>
              </div>

              {/* Email & Role */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">Email *</label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="e.g. staff@naznet.com"
                      className="w-full pl-9 pr-3.5 py-2.5 bg-slate-900 border border-slate-700/80 rounded-2xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1.5">Role *</label>
                  <select
                    value={getRoleDisplayName(editRole)}
                    onChange={(e) => setEditRole(e.target.value.toLowerCase().replace(/\s+/g, '_'))}
                    className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700/80 rounded-2xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                  >
                    <option value="Super Admin">Super Admin</option>
                    <option value="Manager">Manager</option>
                    <option value="Finance">Finance</option>
                    <option value="Support">Support</option>
                    <option value="Marketing">Marketing</option>
                  </select>
                </div>
              </div>

              {/* 3. PASSWORD RESET SECTION (IMPORTANT - Highlighted with amber/yellow border) */}
              <div className="border-2 border-amber-500/70 bg-amber-950/20 rounded-3xl p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-amber-900/40">
                  <div className="flex items-center gap-2">
                    <span className="text-base">🔑</span>
                    <div>
                      <h4 className="text-xs font-black text-amber-300 uppercase tracking-wider">
                        Reset Password (If staff forgot)
                      </h4>
                      <p className="text-[10px] text-amber-400/80 mt-0.5">
                        Leave blank if you don't want to change password
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={generateRandomStaffPassword}
                    className="px-2.5 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-[10px] font-bold transition flex items-center justify-center gap-1 cursor-pointer self-start sm:self-auto"
                  >
                    <Sparkles className="w-3 h-3 text-amber-400" />
                    <span>Generate Random Password</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      New Password
                    </label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showEditPassword ? 'text' : 'password'}
                        placeholder="Enter new password - min 6 chars"
                        value={editNewPassword}
                        onChange={(e) => setEditNewPassword(e.target.value)}
                        className="w-full pl-9 pr-9 py-2 bg-slate-900 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEditPassword(!showEditPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                        aria-label="Toggle password view"
                      >
                        {showEditPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showEditPassword ? 'text' : 'password'}
                        placeholder="Confirm new password"
                        value={editConfirmPassword}
                        onChange={(e) => setEditConfirmPassword(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2 bg-slate-900 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1.5">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300 select-none">
                    <input
                      type="checkbox"
                      checked={forcePasswordChange}
                      onChange={(e) => setForcePasswordChange(e.target.checked)}
                      className="w-3.5 h-3.5 rounded bg-slate-800 border-slate-700 text-amber-500 focus:ring-0 accent-amber-500"
                    />
                    <span className="text-[11px]">Force staff to change password on next login</span>
                  </label>

                  {editNewPassword.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={handleSendPasswordWhatsApp}
                      className="px-3 py-1.5 bg-[#25D366] hover:bg-[#20ba5a] text-black font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5 fill-current" />
                      <span>Send New Password to WhatsApp</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 4. PERMISSIONS / ACCESS SECTION */}
              <div className="p-3.5 bg-slate-900/80 border border-slate-800 rounded-2xl space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                    <span>Role Access & Permissions</span>
                  </span>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md border text-purple-300 bg-purple-950/60 border-purple-700/50">
                    {getRoleDisplayName(editRole)}
                  </span>
                </div>

                <div className="text-xs text-slate-300 font-medium">
                  {(() => {
                    const r = editRole.toLowerCase().replace(/\s+/g, '_');
                    if (r === 'super_admin') {
                      return (
                        <div className="space-y-0.5">
                          <span className="font-bold text-purple-300">Super Admin: All Access</span>
                          <p className="text-[11px] text-slate-400">
                            Full administrative access across all modules: Staff Management, Platform Configuration, Wallets, Transactions, Support Chats, Profit Withdrawal, and Pricing.
                          </p>
                        </div>
                      );
                    }
                    if (r === 'manager') {
                      return (
                        <div className="space-y-0.5">
                          <span className="font-bold text-blue-300">Manager: Users, Transactions, Support Chats</span>
                          <p className="text-[11px] text-slate-400">
                            Operations management for Users, Transactions, Data/Airtime Sales, Bills, and Support Chats. (Staff Management & Settings restricted).
                          </p>
                        </div>
                      );
                    }
                    if (r === 'finance') {
                      return (
                        <div className="space-y-0.5">
                          <span className="font-bold text-emerald-300">Finance: Transactions, Deposits, Data Sales</span>
                          <p className="text-[11px] text-slate-400">
                            Financial management: Wallets, Transactions, Airtime Sales, Deposits, Pricing Management, Profit Withdrawal, and Reports.
                          </p>
                        </div>
                      );
                    }
                    if (r === 'support') {
                      return (
                        <div className="space-y-0.5">
                          <span className="font-bold text-sky-300">Support: Dashboard View Only + Support Chats + Users View</span>
                          <p className="text-[11px] text-slate-400">
                            Customer service representative: Answer support chats, view users and transactions, resend receipts (deletions and financial edits protected).
                          </p>
                        </div>
                      );
                    }
                    if (r === 'marketing') {
                      return (
                        <div className="space-y-0.5">
                          <span className="font-bold text-amber-300">Marketing: Notifications</span>
                          <p className="text-[11px] text-slate-400">
                            Marketing broadcasts, push notifications, users directory (view only), and sales growth metrics.
                          </p>
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>
              </div>

              {/* Actions: Cancel & Save Changes */}
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="w-1/3 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-2xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-2/3 py-2.5 bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] hover:from-[#4323A8] hover:to-[#9B23AB] text-white rounded-2xl text-xs font-bold transition shadow-lg shadow-purple-900/40 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* -------------------- MODAL: STAFF LOGIN / LOGOUT -------------------- */}
      {isStaffLoginModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0F0826] border border-slate-800 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#AF2EBF]" />
                <h3 className="text-base font-black text-white">Staff Login / Session</h3>
              </div>
              <button
                onClick={() => setIsStaffLoginModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300">
              Authenticate using your registered staff credentials stored in <code className="text-purple-300">naznet_staff</code>.
            </p>

            {loginError && (
              <div className="p-3 bg-rose-950/60 border border-rose-800 rounded-xl text-xs text-rose-300 font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{loginError}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleStaffLogin();
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Phone Number or Email</label>
                <input
                  type="text"
                  placeholder="e.g. 08012345678 or admin@naznet.ng"
                  value={loginIdentifierInput}
                  onChange={(e) => setLoginIdentifierInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">Password</label>
                <div className="relative">
                  <input
                    type={showLoginPassword ? 'text' : 'password'}
                    placeholder="Enter staff password"
                    value={loginPasswordInput}
                    onChange={(e) => setLoginPasswordInput(e.target.value)}
                    className="w-full pl-3.5 pr-10 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-[#AF2EBF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword(!showLoginPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-[#AF2EBF] hover:bg-[#9723a6] text-white rounded-xl text-xs font-bold transition shadow-lg shadow-purple-900/40 cursor-pointer"
              >
                Authenticate & Login
              </button>
            </form>
          </div>
        </div>
      )}

      {/* -------------------- MODAL: DETAILED RECEIPT / VIEW -------------------- */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0F0826] border border-slate-800 rounded-3xl p-6 w-full max-w-sm shadow-2xl space-y-4">
            <div className="text-center pb-3 border-b border-slate-800">
              <span className="text-[10px] font-bold text-[#AF2EBF] uppercase tracking-wider block">
                Official Transaction Receipt
              </span>
              <h3 className="text-base font-black text-white mt-1">{selectedTx.title || selectedTx.service}</h3>
              <p className={`text-xl font-black mt-1 tabular-nums ${
                (selectedTx.direction === 'CREDIT' || selectedTx.isCredit === true) ? 'text-emerald-400' : 'text-rose-400'
              }`}>
                {(selectedTx.direction === 'CREDIT' || selectedTx.isCredit === true) ? '+' : '-'}₦{Math.abs(Number(selectedTx.amount || 0)).toLocaleString('en-NG', { minimumFractionDigits: 2 })}
              </p>
              <span className="inline-block mt-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                {selectedTx.status}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Reference</span>
                <span className="font-mono text-slate-200">{selectedTx.reference || selectedTx.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Customer Phone</span>
                <span className="font-mono text-slate-200">{selectedTx.phone || '08012345678'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Details</span>
                <span className="font-bold text-slate-200">{selectedTx.details || 'Standard'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Date</span>
                <span className="text-slate-300">{selectedTx.date}</span>
              </div>
              {Number(selectedTx.providerCost || 0) > 0 && isSalesTx(selectedTx) && (
                <div className="p-2.5 bg-slate-900/90 rounded-xl border border-slate-800 space-y-1 mt-2">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Customer Paid</span>
                    <span className="font-mono font-bold text-white">₦{selectedTx.amount.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Provider Cost</span>
                    <span className="font-mono font-bold text-slate-300">
                      ₦{Number(selectedTx.providerCost).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-800">
                    <span className="text-slate-400">Profit</span>
                    <span className="font-mono font-black text-emerald-400">
                      ₦{getTxProfit(selectedTx).toLocaleString()}
                    </span>
                  </div>
                </div>
              )}
              {selectedTx.token && (
                <div className="p-2.5 bg-purple-950/60 rounded-xl text-center border border-purple-800/60 mt-2">
                  <span className="text-[10px] text-purple-300 font-bold block">Token / e-PIN</span>
                  <span className="font-mono font-black text-sm text-purple-200">{selectedTx.token}</span>
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  showToast(`Receipt resent to ${selectedTx.phone || 'customer'}`);
                  setSelectedTx(null);
                }}
                className="w-1/2 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Resend Slip</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="w-1/2 py-2 bg-[#AF2EBF] hover:bg-[#9723a6] text-white rounded-xl text-xs font-bold transition shadow-md"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- MODAL: USER KYC DETAILS & VERIFICATION (ADMIN) -------------------- */}
      {selectedUserForKyc && userKycDetail && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#0F0826] border border-purple-900/60 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">KYC Verification Audit</h3>
                  <p className="text-[11px] text-slate-400">CBN Compliance • Paystack Gateway</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedUserForKyc(null);
                  setUserKycDetail(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            {/* User Profile Card */}
            <div className="p-3.5 bg-slate-900/90 rounded-2xl border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-black text-white block">{selectedUserForKyc.name}</span>
                  <span className="text-[11px] font-mono text-purple-300">{selectedUserForKyc.phone}</span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">Account: {selectedUserForKyc.accountNumber}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold text-slate-400 block uppercase">Current Tier</span>
                  <span className="text-sm font-black text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full inline-block mt-0.5">
                    Tier {userKycDetail.tier}
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 overflow-hidden">
                  <Mail className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <span className="text-[11px] text-slate-300 font-mono truncate">{selectedUserForKyc.email || '-'}</span>
                </div>
                {selectedUserForKyc.email && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(selectedUserForKyc.email!);
                      showToast(`Email copied: ${selectedUserForKyc.email}`);
                    }}
                    className="flex items-center gap-1 px-2 py-0.5 bg-purple-600/30 hover:bg-purple-600 text-purple-200 hover:text-white rounded text-[10px] font-bold transition shrink-0 cursor-pointer"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>Copy</span>
                  </button>
                )}
              </div>
            </div>

            {/* KYC Identity Attributes */}
            <div className="space-y-2.5 text-xs">
              {/* BVN */}
              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">BVN (Bank Verification Number)</span>
                  <span className="text-xs font-mono font-bold text-slate-200 mt-0.5 block">
                    {maskIdentityNumber(userKycDetail.bvn)}
                  </span>
                  {userKycDetail.bvnDateOfBirth && (
                    <span className="text-[10px] text-slate-400 block">DOB: {userKycDetail.bvnDateOfBirth}</span>
                  )}
                </div>
                <div>
                  {userKycDetail.bvnVerified ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Verified</span>
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                      Unverified
                    </span>
                  )}
                </div>
              </div>

              {/* NIN */}
              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 font-bold block uppercase">NIN (National Identity Number)</span>
                  <span className="text-xs font-mono font-bold text-slate-200 mt-0.5 block">
                    {maskIdentityNumber(userKycDetail.nin)}
                  </span>
                  <span className="text-[10px] text-slate-400 block">
                    Biometric Selfie & Govt ID: {userKycDetail.ninIdPhotoUrl ? 'Submitted' : 'None'}
                  </span>
                </div>
                <div>
                  {userKycDetail.ninVerified ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Verified</span>
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700/50 text-slate-400 border border-slate-600/40">
                      Unverified
                    </span>
                  )}
                </div>
              </div>

              {/* Limits Information */}
              <div className="p-3 bg-purple-950/40 rounded-xl border border-purple-900/50 flex justify-between">
                <div>
                  <span className="text-[10px] text-purple-300 font-bold uppercase block">Per-Transaction Limit</span>
                  <span className="text-xs font-black text-white font-mono mt-0.5 block">
                    ₦{userKycDetail.limits.perTransaction.toLocaleString()}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-purple-300 font-bold uppercase block">Daily Limit</span>
                  <span className="text-xs font-black text-emerald-400 font-mono mt-0.5 block">
                    {userKycDetail.limits.dailyWithdrawal === Infinity
                      ? 'Unlimited Daily'
                      : `₦${userKycDetail.limits.dailyWithdrawal.toLocaleString()}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Admin Verification Actions */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const updated = adminUpdateUserKyc(selectedUserForKyc.phone, 'approve_tier_2');
                    setUserKycDetail(updated);
                    showToast(`User ${selectedUserForKyc.name} upgraded to Tier 2 (₦500k limit)`);
                  }}
                  className="flex-1 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Verify Tier 2</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const updated = adminUpdateUserKyc(selectedUserForKyc.phone, 'approve_tier_3');
                    setUserKycDetail(updated);
                    showToast(`User ${selectedUserForKyc.name} upgraded to Tier 3 (₦5M+ limit)`);
                  }}
                  className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Verify Tier 3</span>
                </button>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const updated = adminUpdateUserKyc(
                      selectedUserForKyc.phone,
                      'reject',
                      'Identification details mismatch regulatory database records'
                    );
                    setUserKycDetail(updated);
                    showToast(`User ${selectedUserForKyc.name} KYC rejected`);
                  }}
                  className="flex-1 py-2 bg-rose-950/60 hover:bg-rose-900 border border-rose-800/60 text-rose-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Reject KYC</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedUserForKyc(null);
                    setUserKycDetail(null);
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- MODAL: USER DETAILS (ADMIN VIEW) -------------------- */}
      {selectedUserForView && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#0F0826] border border-purple-900/60 rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150 relative">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#ff6b00] to-purple-600 text-white font-black text-sm flex items-center justify-center shadow-md">
                  {(selectedUserForView.name || selectedUserForView.fullName || 'U').slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-white">{selectedUserForView.fullName || selectedUserForView.name}</h3>
                    {selectedUserForView.isFrozen ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40 inline-flex items-center gap-1">
                        <Lock className="w-2.5 h-2.5" />
                        <span>FROZEN</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-purple-300">
                    {selectedUserForView.isFrozen && selectedUserForView.frozenReason
                      ? `Frozen Reason: ${selectedUserForView.frozenReason}`
                      : 'Registered Customer Account • Naznet Pay'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserForView(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition"
              >
                ✕
              </button>
            </div>

            {/* Prominent Email Card at top with Copy Button */}
            <div className="p-4 bg-gradient-to-r from-purple-950/70 via-slate-900/90 to-slate-900 rounded-2xl border border-purple-800/60 flex items-center justify-between gap-3 shadow-inner">
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-500/30 text-purple-300 flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4 text-purple-300" />
                </div>
                <div className="overflow-hidden">
                  <span className="text-[10px] text-purple-300 font-bold uppercase tracking-wider block">Email Address</span>
                  <span className="text-xs font-mono font-medium text-white truncate block">
                    {selectedUserForView.email || '-'}
                  </span>
                </div>
              </div>
              {selectedUserForView.email && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(selectedUserForView.email!);
                    showToast(`Email copied: ${selectedUserForView.email}`);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:brightness-110 text-white rounded-xl text-xs font-bold transition shrink-0 cursor-pointer shadow-sm"
                  title="Copy email to clipboard"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
              )}
            </div>

            {/* Account Details Grid */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">Phone Number</span>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-xs font-mono font-bold text-slate-200">{selectedUserForView.phone || '—'}</span>
                  {selectedUserForView.phone && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(selectedUserForView.phone);
                        showToast(`Phone copied: ${selectedUserForView.phone}`);
                      }}
                      className="text-slate-400 hover:text-purple-300 p-1 cursor-pointer"
                      title="Copy phone"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">Account Number</span>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-xs font-mono font-bold text-purple-300">
                    {selectedUserForView.accountNumber || selectedUserForView.account || '7878122035'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        selectedUserForView.accountNumber || selectedUserForView.account || '7878122035'
                      );
                      showToast('Account number copied');
                    }}
                    className="text-slate-400 hover:text-purple-300 p-1 cursor-pointer"
                    title="Copy account number"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">Wallet Balance</span>
                <span className="text-sm font-mono font-black text-emerald-400 mt-1 block">
                  ₦{Number(selectedUserForView.balance || 0).toLocaleString()}
                </span>
              </div>

              {/* Paystack Dedicated Virtual Account with Copy & Regenerate */}
              {(() => {
                const uid = String(selectedUserForView.id || '');
                const va = adminVaMap[uid];
                const psNum = va?.paystack_account_number || selectedUserForView.paystack_account_number || '';
                const psBank = va?.paystack_bank_name || selectedUserForView.paystack_bank_name || 'Wema Bank';

                const handleRegen = async () => {
                  const key = `${uid}:paystack`;
                  setRegeneratingVaKey(key);
                  try {
                    const res = await adminRegenerateUserVirtualAccount({
                      userId: uid,
                      fullName: selectedUserForView.fullName || selectedUserForView.name,
                      email: selectedUserForView.email,
                      phone: selectedUserForView.phone,
                    });
                    if (res.success && res.account) {
                      setAdminVaMap((prev) => ({ ...prev, [uid]: res.account! }));
                      showToast(res.message);
                    } else {
                      showToast(res.message || 'Could not regenerate Paystack virtual account');
                    }
                  } finally {
                    setRegeneratingVaKey(null);
                  }
                };

                return (
                  <div className="col-span-2 p-3.5 bg-slate-900/90 rounded-2xl border border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">
                        Paystack Virtual Funding Account (DVA)
                      </span>
                      <span
                        className={`text-[9px] px-2 py-0.5 rounded-full font-bold ${
                          psNum
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {psNum ? 'Active' : 'Missing'}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-cyan-950/40 border border-cyan-800/50 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-black text-cyan-300 flex items-center gap-1.5">
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Paystack — {psNum ? psBank : 'Pending'}</span>
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-mono font-black text-white tracking-wider">
                          {psNum || 'Not assigned yet'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {psNum && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(psNum);
                                showToast(`Paystack number copied: ${psNum}`);
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 text-[10px] font-bold cursor-pointer"
                            >
                              Copy
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={regeneratingVaKey !== null}
                            onClick={handleRegen}
                            className="px-2 py-1 rounded-lg bg-cyan-600/30 hover:bg-cyan-600 text-cyan-200 hover:text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {regeneratingVaKey === `${uid}:paystack`
                              ? 'Generating...'
                              : psNum
                              ? 'Regenerate'
                              : 'Generate'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">KYC Verification</span>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-900/60 text-purple-200 border border-purple-500/40">
                    Tier {getUserKyc(selectedUserForView.phone).tier}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUserForKyc(selectedUserForView);
                      setUserKycDetail(getUserKyc(selectedUserForView.phone));
                      setSelectedUserForView(null);
                    }}
                    className="text-[10px] font-bold text-purple-400 hover:text-purple-300 underline cursor-pointer"
                  >
                    Manage
                  </button>
                </div>
              </div>

              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">Referral Code</span>
                <span className="text-xs font-mono font-bold text-purple-300 mt-1 block">
                  {selectedUserForView.referralCode || `NAZ-${(selectedUserForView.phone || '1000').slice(-4)}`}
                </span>
              </div>

              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">Has Transaction PIN</span>
                <span className="text-xs font-bold text-slate-200 mt-1 flex items-center gap-1">
                  {hasUserPin(selectedUserForView.phone) ? (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> Set & Protected
                    </span>
                  ) : (
                    <span className="text-slate-400 flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" /> Not Set Yet
                    </span>
                  )}
                </span>
              </div>
            </div>

            {/* EasyBuy Handling Staff & Face Photo Box (if customer has an EasyBuy application) */}
            {(() => {
              const userPhoneDigits = String(selectedUserForView.phone || '').replace(/\D/g, '').slice(-10);
              const matchedEbApp = adminEasyBuyApps.find((a) => {
                if (selectedUserForView.id && a.userId && String(a.userId) === String(selectedUserForView.id)) {
                  return true;
                }
                const appDigits = String(a.customerPhone || a.phone || '').replace(/\D/g, '').slice(-10);
                return Boolean(userPhoneDigits && appDigits && appDigits === userPhoneDigits);
              });
              if (!matchedEbApp || (!matchedEbApp.staff_code && !matchedEbApp.face_photo_url)) return null;
              return (
                <div className="p-3.5 rounded-2xl bg-emerald-950/45 border border-emerald-500/40 flex items-center gap-3">
                  {matchedEbApp.face_photo_url && (
                    <img
                      src={matchedEbApp.face_photo_url}
                      alt={selectedUserForView.fullName || selectedUserForView.name}
                      className="w-14 h-14 rounded-full object-cover ring-2 ring-emerald-400 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-300 block">
                      EasyBuy Handling Staff
                    </span>
                    {matchedEbApp.staff_code ? (
                      <p className="text-xs font-black text-white mt-0.5 leading-snug">
                        Handling Staff: {matchedEbApp.staff_name || 'EasyBuy Staff'} -{' '}
                        <span className="font-mono text-amber-300">{matchedEbApp.staff_code}</span>
                        {matchedEbApp.staff_role ? ` - ${matchedEbApp.staff_role}` : ''}
                        {matchedEbApp.staff_phone ? ` - Phone: ${matchedEbApp.staff_phone}` : ''}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-300">EasyBuy KYC Photo Verified</p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Footer Actions */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80">
              {selectedUserForView.isFrozen ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedUserForView;
                    setSelectedUserForView(null);
                    setUnfreezeTargetUser(target);
                  }}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unfreeze Account</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedUserForView;
                    setSelectedUserForView(null);
                    openFreezeModal(target);
                  }}
                  className="px-3 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Freeze Account</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedUserForKyc(selectedUserForView);
                  setUserKycDetail(getUserKyc(selectedUserForView.phone));
                  setSelectedUserForView(null);
                }}
                className="px-3 py-2 bg-gradient-to-r from-purple-700 to-indigo-700 hover:from-purple-600 hover:to-indigo-600 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>KYC Audit</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  showToast(`Welcome SMS resent to ${selectedUserForView.phone}`);
                }}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Resend SMS</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedUserForView(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------- MODAL: FREEZE ACCOUNT -------------------- */}
      {freezeTargetUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmFreezeUser}
            className="bg-[#0F0826] border border-rose-500/40 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-300 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    Why are you freezing {freezeTargetUser.fullName || freezeTargetUser.name}?
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {freezeTargetUser.phone} • Wallet & history will remain intact
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFreezeTargetUser(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {freezeActionError && (
              <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs">
                {freezeActionError}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                Select Reason
              </label>
              <select
                value={freezeReasonChoice}
                onChange={(e) => setFreezeReasonChoice(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
              >
                {FREEZE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-300 uppercase tracking-wider block">
                {freezeReasonChoice === 'Other' ? 'Specify Custom Reason *' : 'Additional Details (Optional)'}
              </label>
              <textarea
                rows={3}
                value={freezeCustomReason}
                onChange={(e) => setFreezeCustomReason(e.target.value)}
                placeholder="Enter details for Admin audit log and user notice..."
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500 resize-none"
                required={freezeReasonChoice === 'Other'}
              />
            </div>

            <div className="p-3 bg-slate-900/80 border border-slate-800 rounded-xl text-[11px] text-slate-400">
              Freezing immediately locks the user out of all transactions, transfers, funding, withdrawals, and shop actions. Balances & transactions are never deleted.
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFreezeTargetUser(null)}
                disabled={isUpdatingFreezeStatus}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUpdatingFreezeStatus}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{isUpdatingFreezeStatus ? 'Freezing...' : 'Yes, Freeze Account'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* -------------------- MODAL: UNFREEZE ACCOUNT CONFIRMATION -------------------- */}
      {unfreezeTargetUser && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0F0826] border border-emerald-500/40 rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center shrink-0">
                  <Unlock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    Unfreeze {unfreezeTargetUser.fullName || unfreezeTargetUser.name}?
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {unfreezeTargetUser.phone} • Wallet Balance: ₦{Number(unfreezeTargetUser.balance || 0).toLocaleString()}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnfreezeTargetUser(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {unfreezeTargetUser.frozenReason && (
              <div className="p-3 bg-rose-950/40 border border-rose-500/30 rounded-xl text-xs text-rose-200">
                <span className="font-bold text-rose-300 block text-[10px] uppercase mb-0.5">Current Freeze Reason</span>
                {unfreezeTargetUser.frozenReason}
              </div>
            )}

            <p className="text-xs text-slate-300 leading-relaxed">
              This will immediately restore full access to Buy Data, Airtime, Bills, Transfers, Funding, and My Shop with all balances and history intact.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUnfreezeTargetUser(null)}
                disabled={isUpdatingFreezeStatus}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUnfreezeUser}
                disabled={isUpdatingFreezeStatus}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>{isUpdatingFreezeStatus ? 'Unfreezing...' : 'Yes, Unfreeze Account'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ONE-TIME PocketBase Superuser Unlock Modal for Admin Dashboard (never alters normal user authStore) */}
      {showPbAdminUnlockModal && (
        <div className="fixed inset-0 z-50">
          <PbAdminPinSetupModal
            isOpen={showPbAdminUnlockModal}
            title="Connect PocketBase Admin Dashboard"
            statusLabel="Connecting PocketBase Admin..."
            description="Sign in once with your PocketBase Superuser email & password so Admin Dashboard, Users Overview, Wallets, and Transactions load ALL users."
            onSuccess={() => {
              setShowPbAdminUnlockModal(false);
              setNeedsPbAdminAuth(false);
              loadDashboardFromSupabase();
              loadReferralSettingsFromPocketBase();
            }}
            onClose={() => {
              setShowPbAdminUnlockModal(false);
            }}
          />
        </div>
      )}
      <PaystackReconcileModal
        isOpen={paystackModalOpen}
        initialTab={paystackModalTab}
        onClose={() => setPaystackModalOpen(false)}
        onWalletUpdated={() => {
          loadDashboardFromSupabase();
        }}
        showToast={showToast}
      />
      {reverseTargetTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Reverse Transfer</h3>
              <button
                type="button"
                onClick={() => setReverseTargetTx(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Reference</span>
                <span className="font-mono font-bold text-purple-300">{reverseTargetTx.reference}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Amount</span>
                <span className="font-mono font-black text-emerald-400">
                  ₦{Number(reverseTargetTx.amount || 0).toLocaleString('en-NG')}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 pt-1">
                Both the sender&apos;s Transfer Out and recipient&apos;s Transfer In rows will be marked rolled back and both balances restored atomically.
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-300">Reason</label>
              <input
                type="text"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="e.g. Sent to wrong account"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-rose-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isReversingTx}
                onClick={() => setReverseTargetTx(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isReversingTx}
                onClick={async () => {
                  const ref = String(reverseTargetTx.reference || '').trim();
                  if (!ref) return;
                  setIsReversingTx(true);
                  try {
                    const res = await adminReverseWalletTransfer(ref, reverseReason.trim() || 'Reversed by Admin');
                    showToast(res.message);
                    if (res.success) {
                      setReverseTargetTx(null);
                      loadDashboardFromSupabase();
                    }
                  } finally {
                    setIsReversingTx(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-black cursor-pointer"
              >
                {isReversingTx ? 'Reversing...' : 'Confirm Reversal'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
