import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { EditProfileView } from '../profile/EditProfileView';
import { ChangePasswordView } from '../profile/ChangePasswordView';
import { SecurityView } from '../profile/SecurityView';
import { BankAccountsView } from '../profile/BankAccountsView';
import { NotificationSettingsView } from '../profile/NotificationSettingsView';
import { HelpSupportView } from '../profile/HelpSupportView';
import { KycVerificationView } from '../profile/KycVerificationView';
import { getUserKyc } from '../../utils/kycStorage';
import {
  getCurrentNaznetUser,
  getUsersV3,
  saveUsersV3,
  setCurrentUserV3,
} from '../../utils/userStorage';
import { CLOUDINARY_AVATARS_FOLDER, uploadImageToCloudinary } from '../../lib/cloudinary';
import { compressImageToSmallDataUrl, getThumbnailUrl } from '../../lib/imageOptimization';
import { pb, pbFetchUserRecord, pbGetCurrentAuthRecord } from '../../lib/pocketbaseClient';
import { isUserAdmin } from '../../utils/authGuard';
import { isUserAuthenticated } from '../../utils/platform';
import {
  ArrowLeft,
  User,
  Lock,
  ShieldCheck,
  Building2,
  Bell,
  HelpCircle,
  LogOut,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  BadgeCheck,
  Camera,
  Settings,
  Database,
  LayoutDashboard,
  Star,
} from 'lucide-react';
import { syncUserStars } from '../../utils/starLogic';
import type { StarProgressData } from '../../types';

type ProfileSubView =
  | 'main'
  | 'kyc'
  | 'edit_profile'
  | 'change_password'
  | 'security'
  | 'bank_accounts'
  | 'notifications'
  | 'settings'
  | 'support';

export const ProfileScreen: React.FC = () => {
  const {
    user,
    transactions,
    goBack,
    navigateTo,
    logoutFromSupabase,
    setAuthMode,
    updateUserProfile,
    fetchSupabaseUserData,
  } = useApp();
  const [serverStarProgress, setServerStarProgress] = useState<StarProgressData | null>(null);
  const [subView, setSubView] = useState<ProfileSubView>('main');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [pbVerifiedRole, setPbVerifiedRole] = useState<string>(() => {
    const authRec = pbGetCurrentAuthRecord();
    return String(authRec?.role || user.role || '').trim().toLowerCase();
  });

  // SINGLE SOURCE OF TRUTH: strictly render server-computed starProgress so current level,
  // transaction count, and next level ALWAYS agree.
  const activeServerStarProgress: StarProgressData | null =
    serverStarProgress || user?.starProgress || null;
  const starProgress = activeServerStarProgress
    ? activeServerStarProgress
    : {
        stars: (typeof user?.stars === 'number' && user.stars >= 1
          ? Math.max(1, Math.min(5, Math.floor(user.stars)))
          : 1) as 1 | 2 | 3 | 4 | 5,
        level: user?.starLevel || 'BEGINNER',
        totalTransactions: Math.max(0, Math.floor(Number(user?.qualifyingTxCount ?? 0))),
        nextTier: null as StarProgressData['nextTier'],
        remainingToNext: 0,
        progressPercent: 0,
        isMaxLevel: false,
      };

  React.useEffect(() => {
    const syncKey = String(user?.id || user?.referralCode || '').trim();
    if (!syncKey || syncKey === 'guest') return;
    let active = true;
    syncUserStars(syncKey, { force: true }).then((res) => {
      if (active && res?.starProgress) {
        setServerStarProgress(res.starProgress);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id, user?.referralCode]);

  const currentUserObj = getCurrentNaznetUser();
  const phone = currentUserObj.phone || user.phoneNumber || '';
  const [kycRecord, setKycRecord] = useState(() => getUserKyc(phone));
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || currentUserObj.avatar || '');

  React.useEffect(() => {
    setAvatarUrl(user.avatarUrl || getCurrentNaznetUser().avatar || '');
  }, [user.avatarUrl]);

  // Verify the current user's live role directly from their PocketBase `users` record
  React.useEffect(() => {
    let cancelled = false;
    const verifyPocketBaseRole = async () => {
      if (!isUserAuthenticated(user)) {
        if (!cancelled) setPbVerifiedRole('');
        return;
      }

      const authRec = pbGetCurrentAuthRecord();
      const targetUserId = String(authRec?.id || user.id || '').trim();
      if (!targetUserId) {
        if (!cancelled) setPbVerifiedRole(String(user.role || '').trim().toLowerCase());
        return;
      }

      try {
        const freshRecord = await pbFetchUserRecord(targetUserId);
        if (cancelled || !freshRecord) return;
        const freshRole = String(freshRecord.role || '').trim().toLowerCase();
        setPbVerifiedRole(freshRole);

        // Keep pb.authStore synced if role changed on the PocketBase record
        if (pb.authStore.isValid && pb.authStore.record && String(pb.authStore.record.id) === targetUserId) {
          if (String(pb.authStore.record.role || '').trim().toLowerCase() !== freshRole) {
            pb.authStore.save(pb.authStore.token, {
              ...pb.authStore.record,
              role: freshRecord.role,
            });
            fetchSupabaseUserData();
          }
        }
      } catch {
        // Fallback to existing authenticated user role
      }
    };

    verifyPocketBaseRole();
    return () => {
      cancelled = true;
    };
  }, [user.id, user.role, fetchSupabaseUserData]);

  const isAdminUser =
    isUserAuthenticated(user) &&
    (isUserAdmin(user) || pbVerifiedRole === 'admin' || pbVerifiedRole === 'super_admin');

  const openAdminTab = (tab: 'Dashboard' | 'Pricing Management') => {
    if (!isAdminUser) return;
    try {
      sessionStorage.setItem('naznet_admin_initial_tab', tab);
      window.dispatchEvent(new CustomEvent('naznet_admin_open_tab', { detail: tab }));
    } catch {
      // ignore storage errors
    }
    navigateTo('admin');
  };

  const handleQuickAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingAvatar(true);
    try {
      let uploadedUrl = '';
      try {
        uploadedUrl = await uploadImageToCloudinary(file, {
          folder: CLOUDINARY_AVATARS_FOLDER,
        });
      } catch {
        uploadedUrl = await compressImageToSmallDataUrl(file);
      }
      setAvatarUrl(uploadedUrl);
      const users = getUsersV3();
      const idx = users.findIndex(
        (u) =>
          u.accountNumber === currentUserObj.accountNumber ||
          u.phone === currentUserObj.phone
      );
      if (idx !== -1) {
        users[idx].avatar = uploadedUrl;
        saveUsersV3(users);
        setCurrentUserV3(users[idx]);
      } else {
        setCurrentUserV3({ ...currentUserObj, avatar: uploadedUrl });
      }
      await updateUserProfile({ avatarUrl: uploadedUrl });
    } catch {
      // ignore
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  React.useEffect(() => {
    const handleUpdate = () => {
      setKycRecord(getUserKyc(phone));
    };
    window.addEventListener('naznet_kyc_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('naznet_kyc_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [phone]);

  // Dedicated subpage views
  if (subView === 'kyc') {
    return <KycVerificationView onBack={() => setSubView('main')} />;
  }

  if (subView === 'edit_profile') {
    return <EditProfileView onBack={() => setSubView('main')} />;
  }

  if (subView === 'change_password') {
    return <ChangePasswordView onBack={() => setSubView('main')} />;
  }

  if (subView === 'security') {
    return <SecurityView onBack={() => setSubView('main')} />;
  }

  if (subView === 'bank_accounts') {
    return <BankAccountsView onBack={() => setSubView('main')} />;
  }

  if (subView === 'notifications') {
    return <NotificationSettingsView onBack={() => setSubView('main')} />;
  }

  if (subView === 'support') {
    return <HelpSupportView onBack={() => setSubView('main')} />;
  }

  if (subView === 'settings') {
    const canAccessAdmin = isAdminUser;
    return (
      <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
        <PhoneStatusBar />

        <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
          <button
            type="button"
            onClick={() => setSubView('main')}
            className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
            aria-label="Back to Profile"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-sm font-black text-slate-900 tracking-tight">Settings</h1>
          <div className="w-8"></div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* Standard App Settings */}
          <div className="bg-white rounded-3xl p-2 border border-slate-200/80 shadow-xs divide-y divide-slate-100">
            <div
              onClick={() => setSubView('security')}
              className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 transition rounded-2xl cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-800">PIN & App Lock</h3>
                  <p className="text-[10px] text-slate-400">Manage transaction PIN and security lock</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>

            <div
              onClick={() => setSubView('notifications')}
              className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 transition rounded-2xl cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-800">Alerts & Notifications</h3>
                  <p className="text-[10px] text-slate-400">Configure transaction and order alerts</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>

            <div
              onClick={() => setSubView('change_password')}
              className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 transition rounded-2xl cursor-pointer group"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-800">Account Password</h3>
                  <p className="text-[10px] text-slate-400">Update your login password</p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>
          </div>

          {/* Paystack VTU Gateway Live Status */}
          <div className="bg-white rounded-3xl p-3.5 border border-emerald-200/80 shadow-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-black text-slate-900">Paystack Status: LIVE</h3>
                <p className="text-[10px] text-slate-500">
                  VTU Wallet &amp; Bill Payments active (EasyBuy uses Monnify)
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black uppercase tracking-wider shrink-0">
              LIVE
            </span>
          </div>

          {/* Admin-only Controls — strictly visible ONLY when PocketBase users.role === 'admin' */}
          {canAccessAdmin && (
            <div className="bg-slate-900 rounded-3xl p-4 border border-purple-500/30 shadow-md space-y-2.5 text-white">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-purple-300">
                  Admin Controls
                </span>
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  Role: Admin
                </span>
              </div>

              <button
                type="button"
                onClick={() => openAdminTab('Dashboard')}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-purple-600 hover:bg-purple-500 transition text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                    <LayoutDashboard className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-white">Admin Panel</h3>
                    <p className="text-[10px] text-purple-100">
                      Referral settings, users, orders &amp; withdrawals
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-white" />
              </button>

              <button
                type="button"
                onClick={() => openAdminTab('Pricing Management')}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-blue-600 hover:bg-blue-500 transition text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                    <ShieldCheck className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-white">Providers &amp; Pricing</h3>
                    <p className="text-[10px] text-blue-100">
                      Manage Inlomax, Maskawa &amp; plan mapping
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-white" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isAdminUser) {
                    navigateTo('admin_migration');
                  }
                }}
                className="w-full flex items-center justify-between p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 transition text-left"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-slate-700 flex items-center justify-center">
                    <Database className="w-4 h-4 text-purple-300" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-white">Admin Migration</h3>
                    <p className="text-[10px] text-slate-400">PocketBase database migration console</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          )}
        </div>

        <BottomNav />
      </div>
    );
  }

  const menuItems = [
    {
      id: 'edit_profile' as ProfileSubView,
      label: 'Edit Profile',
      description: 'Name, email, phone number',
      icon: User,
    },
    {
      id: 'change_password' as ProfileSubView,
      label: 'Change Password',
      description: 'Current & new password with OTP',
      icon: Lock,
    },
    {
      id: 'security' as ProfileSubView,
      label: 'Security (PIN & Biometrics)',
      description: '4-digit transaction PIN, biometric unlock',
      icon: ShieldCheck,
    },
    {
      id: 'bank_accounts' as ProfileSubView,
      label: 'Bank Accounts',
      description: 'Manage saved withdrawal accounts',
      icon: Building2,
    },
    {
      id: 'notifications' as ProfileSubView,
      label: 'Notification Settings',
      description: 'Push, email, SMS & transaction alerts',
      icon: Bell,
    },
    {
      id: 'settings' as ProfileSubView,
      label: 'Settings',
      description: 'App preferences & account controls',
      icon: Settings,
    },
    {
      id: 'support' as ProfileSubView,
      label: 'Help & Support',
      description: 'WhatsApp 24/7, email, FAQs, app version',
      icon: HelpCircle,
    },
  ];

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true);
    try {
      setAuthMode('login');
      await logoutFromSupabase();
      setShowLogoutConfirm(false);
      navigateTo('auth');
    } catch {
      setAuthMode('login');
      navigateTo('auth');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Profile</h1>
        <div className="w-8"></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* User Card */}
        <div className="bg-gradient-to-tr from-[#4F2EBF] to-[#6A40EE] rounded-3xl p-5 text-white shadow-xl shadow-purple-900/15 flex flex-col items-center text-center relative overflow-hidden">
          <label className="relative mb-2 cursor-pointer group">
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={isUploadingAvatar}
              onChange={handleQuickAvatarUpload}
            />
            <div className="w-16 h-16 rounded-full bg-white p-0.5 shadow-md">
              <div className="w-full h-full rounded-full bg-gradient-to-tr from-purple-200 to-indigo-100 flex items-center justify-center font-black text-xl text-[#4F2EBF] overflow-hidden">
                {avatarUrl ? (
                  <img
                    src={getThumbnailUrl(avatarUrl)}
                    alt="User avatar"
                    className="w-full h-full object-cover"
                  />
                ) : user.fullName ? (
                  user.fullName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
                ) : (
                  'AM'
                )}
              </div>
            </div>
            <div className="absolute -bottom-1 -right-1 bg-emerald-500 group-hover:bg-emerald-400 rounded-full p-1 border-2 border-white transition">
              {isUploadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-white" />
              )}
            </div>
          </label>
          {isUploadingAvatar && (
            <span className="text-[10px] font-bold text-amber-200 animate-pulse mb-1">
              Optimizing image...
            </span>
          )}

          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <h2 className="text-base font-black text-white tracking-tight">{user.fullName}</h2>
            {isAdminUser && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 text-purple-100 border border-white/25 text-[10px] font-bold tracking-wide">
                <ShieldCheck className="w-3 h-3 text-emerald-300" />
                Admin
              </span>
            )}
          </div>
          <span className="text-xs font-mono text-purple-200 mt-0.5">{user.phoneNumber}</span>

          <div className="mt-2.5 flex items-center justify-center flex-wrap gap-2">
            <span
              className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 ${
                kycRecord.tier === 3 && kycRecord.status === 'verified'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  : kycRecord.bvnVerified
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-400/30'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
              }`}
            >
              {kycRecord.tier === 3 && kycRecord.status === 'verified' ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                  Tier 3 Fully Verified
                </>
              ) : kycRecord.bvnVerified ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-blue-400" />
                  Tier 2 BVN Verified
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3 text-amber-400" />
                  Tier 1 Member (Unverified)
                </>
              )}
            </span>
            <span className="text-[10px] font-bold bg-white/10 text-purple-100 px-2.5 py-0.5 rounded-full font-mono">
              ID: {user.walletId}
            </span>
            <span className="text-[10px] font-black bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 px-2.5 py-0.5 rounded-full">
              Paystack Status: LIVE
            </span>
          </div>
        </div>

        {/* STAR LEVEL CARD */}
        <div className="bg-white rounded-3xl p-4 border border-purple-200/80 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-black text-purple-700 uppercase tracking-wider block">
                Star Level
              </span>
              <h3 className="text-base font-black text-slate-900 leading-tight mt-0.5">
                {starProgress.level}{' '}
                <span className="text-xs font-bold text-slate-500">
                  • Star {starProgress.stars}
                </span>
              </h3>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[10px] font-bold text-slate-500 block">
                Successful Tx
              </span>
              <span className="text-lg font-black text-[#AF2EBF] tabular-nums">
                {starProgress.totalTransactions}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5" aria-label={`${starProgress.stars} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((idx) => (
              <Star
                key={idx}
                className={`w-5 h-5 ${
                  idx <= starProgress.stars
                    ? 'text-[#FFD700] fill-[#FFD700] drop-shadow-xs'
                    : 'text-slate-300 fill-slate-100'
                }`}
              />
            ))}
            <span className="ml-auto text-[11px] font-black text-slate-700 tabular-nums">
              {starProgress.progressPercent}%
            </span>
          </div>

          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#AF2EBF] to-amber-400 rounded-full transition-all duration-500"
              style={{ width: `${starProgress.progressPercent}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-600">
              {starProgress.isMaxLevel
                ? 'Maximum Star Level achieved!'
                : starProgress.nextTier
                ? `${starProgress.totalTransactions} / ${starProgress.nextTier.minTx} transactions to reach ${starProgress.nextTier.name} - Star ${starProgress.nextTier.star}`
                : `${starProgress.totalTransactions} successful transactions`}
            </span>
            {!starProgress.isMaxLevel && starProgress.nextTier && (
              <span className="font-black text-amber-600 shrink-0">
                {starProgress.remainingToNext} left
              </span>
            )}
          </div>
        </div>

        {/* Admin Panel & Providers Quick Access — strictly visible only for verified admins */}
        {isAdminUser && (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openAdminTab('Dashboard')}
              className="flex items-center justify-between px-3.5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-purple-500/35 shadow-sm transition group active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/30 text-purple-200 flex items-center justify-center shrink-0">
                  <LayoutDashboard className="w-4 h-4" />
                </div>
                <div className="text-left min-w-0">
                  <div className="text-xs font-bold text-white truncate">Admin Panel</div>
                  <div className="text-[10px] text-slate-400 truncate">Manage app</div>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-purple-300 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </button>

            <button
              type="button"
              onClick={() => openAdminTab('Pricing Management')}
              className="flex items-center justify-between px-3.5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-blue-500/35 shadow-sm transition group active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-blue-500/20 border border-blue-400/30 text-blue-200 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="text-left min-w-0">
                  <div className="text-xs font-bold text-white truncate">Pricing &amp; Backup</div>
                  <div className="text-[10px] text-slate-400 truncate">Plans &amp; failover</div>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-blue-300 shrink-0 group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>
        )}

        {/* KYC LEVEL CARD */}
        {(() => {
          const isFullyVerified = kycRecord.tier === 3 && kycRecord.status === 'verified';
          const isBvnVerified = kycRecord.bvnVerified;
          const isBasicVerified = kycRecord.status === 'verified' && !isBvnVerified && !isFullyVerified;
          const progressStep = isFullyVerified ? 3 : isBvnVerified ? 2 : isBasicVerified ? 1 : 0;

          return (
            <div
              onClick={() => setSubView('kyc')}
              className="bg-gradient-to-br from-purple-950 via-[#1E0F3D] to-slate-900 border border-purple-500/40 rounded-3xl p-4 text-white shadow-md cursor-pointer hover:border-purple-400 transition group active:scale-[0.99]"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#AF2EBF]/30 text-purple-200 border border-purple-400/30 flex items-center justify-center shrink-0">
                    <BadgeCheck className="w-5 h-5 text-purple-300" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black tracking-tight text-white">
                        KYC Level: Tier {kycRecord.tier}
                      </span>
                      <span
                        className={`text-[9px] font-bold px-1.5 py-0.2 rounded-md ${
                          isFullyVerified
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                            : isBvnVerified
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-400/30'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                        }`}
                      >
                        {isFullyVerified
                          ? 'Fully Verified'
                          : isBvnVerified
                          ? 'BVN Linked'
                          : 'Unverified'}
                      </span>
                    </div>
                    <p className="text-[10px] text-purple-200/90 mt-0.5">
                      {kycRecord.tier < 3 ? 'Upgrade to withdraw more & unlock high limits' : 'Maximum withdrawal limits unlocked'}
                    </p>
                  </div>
                </div>

                <ChevronRight className="w-4 h-4 text-purple-300 group-hover:translate-x-0.5 transition-transform" />
              </div>

              {/* Progress Bar 0/3, 1/3, 2/3, 3/3 */}
              <div className="mt-3 space-y-1">
                <div className="flex justify-between items-center text-[10px] font-bold text-purple-200">
                  <span>Verification Progress</span>
                  <span className={progressStep > 0 ? 'text-emerald-300' : 'text-amber-300'}>{progressStep}/3</span>
                </div>
                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden p-0.5 border border-white/10">
                  <div
                    className="h-full bg-gradient-to-r from-purple-400 to-emerald-400 rounded-full transition-all duration-500"
                    style={{ width: `${(progressStep / 3) * 100}%` }}
                  />
                </div>
                <div className="flex justify-between text-[9px] text-purple-300 pt-0.5">
                  <span className={progressStep >= 1 ? 'text-emerald-300 font-bold' : ''}>1. Basic (₦50k)</span>
                  <span className={progressStep >= 2 ? 'text-emerald-300 font-bold' : ''}>2. BVN (₦500k)</span>
                  <span className={progressStep >= 3 ? 'text-emerald-300 font-bold' : ''}>3. NIN (₦5M+)</span>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Menu Items List */}
        <div className="bg-white rounded-3xl p-2 border border-slate-200/80 shadow-xs divide-y divide-slate-100">
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.id}
                onClick={() => setSubView(item.id)}
                className="flex items-center justify-between p-3.5 hover:bg-purple-50/50 transition rounded-2xl cursor-pointer group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-purple-50 text-[#4F2EBF] flex items-center justify-center group-hover:bg-[#4F2EBF] group-hover:text-white transition">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-bold text-slate-800">{item.label}</h3>
                      {(item as any).badge && (
                        <span className="text-[9px] font-black bg-purple-100 text-[#4F2EBF] px-1.5 py-0.2 rounded-md">
                          {(item as any).badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400">{item.description}</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#4F2EBF] group-hover:translate-x-0.5 transition" />
              </div>
            );
          })}

          {/* Logout Confirmation Trigger (Red) */}
          <div
            onClick={() => setShowLogoutConfirm(true)}
            className="flex items-center justify-between p-3.5 hover:bg-rose-50 transition rounded-2xl cursor-pointer text-rose-600 group"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center group-hover:bg-rose-600 group-hover:text-white transition">
                <LogOut className="w-4 h-4 text-rose-600 group-hover:text-white transition" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-rose-600">Logout</h3>
                <p className="text-[10px] text-rose-400">Sign out of your Naznet account</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-rose-400 group-hover:translate-x-0.5 transition" />
          </div>
        </div>

        {/* In-App Install Prompt (auto-hides when already installed or inside APK) */}
        <PWAInstallButton variant="card" />
      </div>

      {/* Logout Confirmation Dialog */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl p-5 w-full max-w-xs shadow-2xl border border-slate-100 flex flex-col items-center text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-sm font-black text-slate-900">Are you sure you want to logout?</h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                You will need to sign in with your email and password to access your wallet and balance.
              </p>
            </div>

            <div className="w-full flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                disabled={isLoggingOut}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                disabled={isLoggingOut}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-md shadow-rose-600/20 transition flex items-center justify-center gap-1.5"
              >
                {isLoggingOut ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Signing out...</span>
                  </>
                ) : (
                  <span>Yes, Logout</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
};
