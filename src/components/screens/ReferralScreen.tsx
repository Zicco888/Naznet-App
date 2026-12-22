import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  Copy,
  Check,
  Share2,
  Gift,
  ArrowUpRight,
  AlertCircle,
  CheckCircle2,
  Lock,
  Wallet,
  Coins,
  Users,
  Clock,
  PauseCircle,
} from 'lucide-react';
import { UnifiedReferral, User } from '../../types';
import { saveCodeOwner } from '../../utils/referralStorage';
import {
  matchesUnifiedReferralOwner,
  normalizeReferralCode,
} from '../../lib/referralSettings';
import { fetchUserFreezeStatusFromSupabase } from '../../lib/accountFreeze';
import {
  pb,
  pbEnsureUniqueReferralCode,
} from '../../lib/pocketbaseClient';
import {
  buildReferralLink,
  buildReferralWhatsAppUrl,
} from '../../config/appUrl';

export interface ReferralScreenProps {
  referrals: UnifiedReferral[];
  currentUser?: User;
  referralsLoaded?: boolean;
  onRefreshReferrals?: () => Promise<void> | void;
}

export const ReferralScreen: React.FC<ReferralScreenProps> = ({
  referrals,
  currentUser,
  referralsLoaded = true,
  onRefreshReferrals,
}) => {
  const {
    user: ctxUser,
    transactions,
    goBack,
    navigateTo,
    withdrawReferral,
    referralSettings,
    referralSettingsLoading,
    refreshReferralSettings,
    fetchSupabaseUserData,
  } = useApp();

  const user = currentUser || ctxUser;

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showWithdrawDialog, setShowWithdrawDialog] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'qualified' | 'pending'>('all');
  const [withdrawSuccessMsg, setWithdrawSuccessMsg] = useState<string | null>(null);
  const [withdrawErrorMsg, setWithdrawErrorMsg] = useState<string | null>(null);

  const authRec: any = pb.authStore.isValid ? pb.authStore.record : null;
  const effectiveUserId = String(authRec?.id || user.id || '').trim();
  const initialCodeCandidate = normalizeReferralCode(user.referralCode || authRec?.referral_code);
  const [liveReferralCode, setLiveReferralCode] = useState<string>(initialCodeCandidate);
  const [sessionWithdrawn, setSessionWithdrawn] = useState<number>(0);

  useEffect(() => {
    const nextCode = normalizeReferralCode(
      user.referralCode || (pb.authStore.record as any)?.referral_code
    );
    if (nextCode) {
      setLiveReferralCode(nextCode);
    }
  }, [user.referralCode]);

  const referralCode =
    liveReferralCode || normalizeReferralCode(user.referralCode || authRec?.referral_code);
  const referralLink = buildReferralLink(referralCode);

  // Sync referral code & trigger global refresh on mount / focus (NO local referrals state!)
  useEffect(() => {
    const refreshLive = async () => {
      await refreshReferralSettings();
      const rec: any = pb.authStore.isValid ? pb.authStore.record : null;
      if (rec?.id && !normalizeReferralCode(user.referralCode || rec.referral_code)) {
        const ensured = await pbEnsureUniqueReferralCode(rec).catch(() => '');
        const norm = normalizeReferralCode(ensured);
        if (norm) {
          setLiveReferralCode(norm);
          saveCodeOwner(norm, {
            id: String(rec.id),
            fullName: user.fullName,
            phone: user.phoneNumber,
            email: user.email,
            referralCode: norm,
          });
          fetchSupabaseUserData(String(rec.id)).catch(() => {});
        }
      } else if (referralCode && effectiveUserId) {
        saveCodeOwner(referralCode, {
          id: effectiveUserId,
          fullName: user.fullName,
          phone: user.phoneNumber,
          email: user.email,
          referralCode,
        });
      }
      if (onRefreshReferrals) {
        await onRefreshReferrals();
      }
    };

    refreshLive();

    const handleLiveRefresh = () => {
      refreshReferralSettings();
      if (onRefreshReferrals) onRefreshReferrals();
    };

    window.addEventListener('naznet_referral_settings_updated', handleLiveRefresh);
    window.addEventListener('focus', handleLiveRefresh);

    return () => {
      window.removeEventListener('naznet_referral_settings_updated', handleLiveRefresh);
      window.removeEventListener('focus', handleLiveRefresh);
    };
  }, [
    effectiveUserId,
    referralCode,
    user.fullName,
    user.phoneNumber,
    user.email,
    user.referralCode,
    refreshReferralSettings,
    fetchSupabaseUserData,
    onRefreshReferrals,
  ]);

  const amountPerReferral = Math.max(0, Number(referralSettings.amount_per_referral ?? 50));
  const minWithdrawal = Math.max(0, Number(referralSettings.min_withdrawal ?? 1000));
  const isReferralActive = referralSettings.is_active !== false;

  // SINGLE SOURCE OF TRUTH: Filter directly from the shared `referrals` prop passed from App.tsx
  const myReferrals = useMemo(
    () =>
      referrals.filter((r) =>
        matchesUnifiedReferralOwner(r, effectiveUserId, referralCode)
      ),
    [referrals, effectiveUserId, referralCode]
  );

  const isReferralPaidOrQualified = (r: UnifiedReferral) =>
    r.status === 'paid' || r.status === 'qualified';

  const totalReferrals = myReferrals.length;
  const qualifiedReferrals = myReferrals.filter(isReferralPaidOrQualified).length;
  const pendingReferrals = myReferrals.filter((r) => !isReferralPaidOrQualified(r)).length;

  // Balance = sum of PAID referral amounts minus any completed referral withdrawals
  const paidEarningsSum = useMemo(
    () =>
      myReferrals.reduce(
        (sum, r) =>
          sum + (isReferralPaidOrQualified(r) ? Math.max(0, Number(r.amount || 0)) : 0),
        0
      ),
    [myReferrals]
  );

  const withdrawnFromTx = useMemo(() => {
    return (transactions || []).reduce((sum, tx) => {
      const refStr = String(tx.reference || tx.referenceId || '').toUpperCase();
      const detLower = String(tx.details || tx.title || '').toLowerCase();
      if (
        refStr.startsWith('REFW') ||
        detLower.includes('withdrew referral') ||
        detLower.includes('referral earnings transfer')
      ) {
        return sum + Math.abs(Number(tx.amount || 0));
      }
      return sum;
    }, 0);
  }, [transactions]);

  const totalWithdrawn = Math.max(withdrawnFromTx, sessionWithdrawn);
  const userStoredBal = Math.max(0, Number(user.referralBalance || 0));
  const balance =
    paidEarningsSum > 0
      ? totalWithdrawn > 0
        ? Math.max(0, paidEarningsSum - totalWithdrawn)
        : Math.max(paidEarningsSum, userStoredBal)
      : Math.max(0, userStoredBal - sessionWithdrawn);

  const threshold = minWithdrawal > 0 ? minWithdrawal : 1;
  const progressPercent =
    minWithdrawal > 0 ? Math.min(100, Math.round((balance / threshold) * 100)) : 100;
  const amountNeeded = Math.max(0, minWithdrawal - balance);
  const isWithdrawEligible = isReferralActive && balance >= minWithdrawal && balance > 0;

  const handleCopy = () => {
    if (!referralCode) return;
    const textToCopy = `${referralCode}\n${referralLink}`;
    navigator.clipboard.writeText(textToCopy);
    setCopiedCode(true);
    setToastMessage('Copied!');
    setTimeout(() => setCopiedCode(false), 2500);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleCopyLinkOnly = () => {
    if (!referralCode) return;
    navigator.clipboard.writeText(referralLink);
    setCopiedLink(true);
    setToastMessage('Copied!');
    setTimeout(() => setCopiedLink(false), 2500);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const whatsappShareUrl = buildReferralWhatsAppUrl(referralCode);

  const handleExecuteWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawErrorMsg(null);

    if (user?.isFrozen) {
      setWithdrawErrorMsg('Account Frozen: Cannot withdraw referral earnings while frozen.');
      navigateTo('frozen');
      return;
    }

    if (user?.id) {
      const liveFreeze = await fetchUserFreezeStatusFromSupabase(user.id);
      if (liveFreeze.isFrozen) {
        setWithdrawErrorMsg(`Account Frozen: ${liveFreeze.frozenReason || 'Cannot withdraw referral earnings while frozen.'}`);
        navigateTo('frozen');
        return;
      }
    }

    if (!isReferralActive) {
      setWithdrawErrorMsg('Referral paused by Admin');
      return;
    }

    if (balance < minWithdrawal) {
      setWithdrawErrorMsg(
        `Minimum withdrawal is ₦${minWithdrawal.toLocaleString()}. You need ₦${amountNeeded.toLocaleString()} more.`
      );
      return;
    }

    const currentBalBefore = balance;
    const result = withdrawReferral(currentBalBefore);
    if (result.success) {
      setSessionWithdrawn((prev) => prev + currentBalBefore);
      setWithdrawSuccessMsg(
        `₦${currentBalBefore.toLocaleString()} moved to your main wallet balance! Primary wallet is now ₦${(user.walletBalance + currentBalBefore).toLocaleString()}.`
      );
      setShowWithdrawDialog(false);
      setToastMessage('Withdrawal Successful! Funds added to wallet.');
      setTimeout(() => setToastMessage(null), 4000);
    } else {
      setWithdrawErrorMsg(result.message);
    }
  };

  const filteredReferrals = myReferrals.filter((r) => {
    const isQual = isReferralPaidOrQualified(r);
    if (activeFilter === 'qualified') return isQual;
    if (activeFilter === 'pending') return !isQual;
    return true;
  });

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3.5 bg-white border-b border-slate-100 shadow-2xs">
        <button
          type="button"
          onClick={goBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-purple-50 hover:text-[#AF2EBF] transition"
          aria-label="Go Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-black text-slate-900 tracking-tight">Refer & Earn</h1>
        <div className="w-8"></div>
      </div>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 backdrop-blur-md text-white px-4 py-2.5 rounded-full shadow-2xl flex items-center gap-2 border border-slate-700 animate-in fade-in slide-in-from-top-2 duration-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-bold">{toastMessage}</span>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Paused Banner when Admin sets is_active = false */}
        {!referralSettingsLoading && !isReferralActive && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-3 shadow-xs">
            <PauseCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-xs font-black uppercase tracking-wide text-rose-900">
                Referral paused by Admin
              </h3>
              <p className="text-[11px] text-rose-700 mt-0.5 leading-relaxed">
                New referral rewards and withdrawals are temporarily paused by Admin. Existing balances remain safely stored.
              </p>
            </div>
          </div>
        )}

        {/* Success Alert Banner when recently withdrawn */}
        {withdrawSuccessMsg && (
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-2xl flex items-center justify-between gap-2 shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span className="font-bold">{withdrawSuccessMsg}</span>
            </div>
            <button
              onClick={() => setWithdrawSuccessMsg(null)}
              className="text-emerald-700 hover:text-emerald-900 font-bold text-xs p-1"
            >
              ✕
            </button>
          </div>
        )}

        {/* 1. YOUR REFERRAL CODE CARD */}
        <div className="bg-gradient-to-tr from-[#AF2EBF] via-[#9421A5] to-[#670E75] rounded-3xl p-5 text-white shadow-xl shadow-purple-900/20 relative overflow-hidden">
          <div className="absolute -top-12 -right-12 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />

          <div className="flex items-center justify-between">
            <span className="text-xs text-purple-100 font-black uppercase tracking-wider flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-purple-200" />
              <span>Your Referral Code</span>
            </span>
            <span className="text-[10px] bg-white/20 backdrop-blur-xs text-white px-2.5 py-0.5 rounded-full font-bold">
              {isReferralActive
                ? `₦${amountPerReferral.toLocaleString()} per referral`
                : 'Referral paused by Admin'}
            </span>
          </div>

          <div className="mt-3.5 flex items-center justify-between bg-black/25 backdrop-blur-md rounded-2xl p-2.5 border border-white/15">
            <span className="text-2xl font-mono font-black text-white tracking-widest pl-2">
              {referralCode || 'Loading...'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!referralCode}
                onClick={handleCopy}
                className="py-2 px-3.5 bg-white text-[#AF2EBF] hover:bg-purple-50 rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-sm active:scale-95 disabled:opacity-50"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600 stroke-[3px]" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <a
                href={referralCode ? whatsappShareUrl : undefined}
                target="_blank"
                rel="noopener noreferrer"
                className={`py-2 px-3.5 bg-[#25D366] text-white hover:bg-[#20ba5a] rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-sm active:scale-95 ${
                  !referralCode ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between bg-white/10 rounded-xl px-3 py-1.5 border border-white/10">
            <span className="text-[11px] font-mono text-purple-100 truncate pr-2">
              {referralLink}
            </span>
            <button
              type="button"
              onClick={handleCopyLinkOnly}
              className="text-[10px] font-bold text-white bg-white/20 hover:bg-white/30 px-2 py-0.5 rounded-md transition shrink-0 flex items-center gap-1"
            >
              {copiedLink ? <Check className="w-3 h-3 text-emerald-300" /> : <Copy className="w-3 h-3" />}
              <span>{copiedLink ? 'Copied' : 'Link'}</span>
            </button>
          </div>

          <p className="text-[11px] text-purple-100/90 mt-2.5 leading-relaxed">
            {isReferralActive ? (
              <>
                Invite friends to register with <strong className="text-white font-mono">{referralCode}</strong>. When they make their first purchase (Data, Airtime, Exam PIN, etc.), you automatically receive ₦{amountPerReferral.toLocaleString()}!
              </>
            ) : (
              <>Referral paused by Admin. Rewards will resume once re-enabled.</>
            )}
          </p>
        </div>

        {/* 2. Earnings Balance & Progress Bar Card */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                Referral Earnings Balance
              </span>
              <div className="text-3xl font-black text-slate-900 mt-0.5 tracking-tight">
                ₦{balance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}
              </div>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-purple-50 text-[#AF2EBF] flex items-center justify-center font-black">
              <Coins className="w-6 h-6" />
            </div>
          </div>

          {/* Progress Bar */}
          <div>
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-[#AF2EBF]">
                ₦{balance.toLocaleString()} / ₦{minWithdrawal.toLocaleString()}
              </span>
              <span className="text-slate-500">{progressPercent}%</span>
            </div>
            <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden p-0.5 border border-slate-200/60">
              <div
                className="h-full bg-gradient-to-r from-[#AF2EBF] to-purple-500 rounded-full transition-all duration-500"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Withdrawal Unlock Status */}
          {!isReferralActive ? (
            <div className="flex items-center gap-2 text-xs text-rose-800 bg-rose-50 p-3 rounded-2xl border border-rose-200">
              <PauseCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                <strong>Referral paused by Admin</strong>
              </span>
            </div>
          ) : balance < minWithdrawal ? (
            <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 p-3 rounded-2xl border border-amber-200">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {balance === 0 ? (
                  <>
                    You need <strong>₦{minWithdrawal.toLocaleString()}</strong> to unlock withdrawal
                  </>
                ) : (
                  <>
                    You need <strong>₦{amountNeeded.toLocaleString()} more</strong> to unlock ₦{minWithdrawal.toLocaleString()} withdrawal
                  </>
                )}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 p-3 rounded-2xl border border-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                <strong>Withdrawal Unlocked!</strong> You can now transfer your ₦{balance.toLocaleString()} earnings directly to your main wallet.
              </span>
            </div>
          )}

          {/* Withdraw Button */}
          <button
            type="button"
            onClick={() => {
              if (isWithdrawEligible) {
                setShowWithdrawDialog(true);
              }
            }}
            disabled={!isWithdrawEligible}
            className={`w-full py-3.5 rounded-2xl font-black text-xs transition flex items-center justify-center gap-2 ${
              isWithdrawEligible
                ? 'bg-[#AF2EBF] hover:bg-[#9421A5] text-white shadow-lg shadow-purple-600/30 cursor-pointer active:scale-[0.99]'
                : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
            }`}
          >
            {!isReferralActive ? (
              <>
                <Lock className="w-4 h-4" />
                <span>Referral paused by Admin</span>
              </>
            ) : isWithdrawEligible ? (
              <>
                <ArrowUpRight className="w-4 h-4" />
                <span>Withdraw Referral Earnings (₦{balance.toLocaleString()})</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>Withdraw (Min ₦{minWithdrawal.toLocaleString()})</span>
              </>
            )}
          </button>
        </div>

        {/* 3. Three Metric Counters */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="bg-white p-3 rounded-2xl border border-slate-200/70 text-center shadow-2xs">
            <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Referrals</span>
            <div className="text-xl font-black text-slate-900 mt-0.5">{totalReferrals}</div>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-emerald-200/70 text-center shadow-2xs">
            <span className="text-[10px] font-bold text-emerald-600 uppercase block">Qualified</span>
            <div className="text-xl font-black text-emerald-600 mt-0.5">{qualifiedReferrals}</div>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-amber-200/70 text-center shadow-2xs">
            <span className="text-[10px] font-bold text-amber-600 uppercase block">Pending</span>
            <div className="text-xl font-black text-amber-600 mt-0.5">{pendingReferrals}</div>
          </div>
        </div>

        {/* 4. REFERRED USERS LIST */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                Referred Users List
              </h3>
              <span className="text-[11px] text-slate-400 font-medium">
                {myReferrals.length} registered member{myReferrals.length === 1 ? '' : 's'}
              </span>
            </div>

            {myReferrals.length > 0 && (
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setActiveFilter('all')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition ${
                    activeFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFilter('qualified')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition ${
                    activeFilter === 'qualified'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-700 hover:text-emerald-900'
                  }`}
                >
                  Qualified ({qualifiedReferrals})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFilter('pending')}
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition ${
                    activeFilter === 'pending'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-amber-700 hover:text-amber-900'
                  }`}
                >
                  Pending ({pendingReferrals})
                </button>
              </div>
            )}
          </div>

          {!referralsLoaded && myReferrals.length === 0 ? (
            <div className="text-center py-10 px-4 bg-slate-50/80 rounded-2xl border border-dashed border-slate-200">
              <div className="w-8 h-8 border-2 border-purple-200 border-t-[#AF2EBF] rounded-full animate-spin mx-auto mb-3" />
              <p className="text-xs font-bold text-slate-500">Loading referrals from PocketBase...</p>
            </div>
          ) : referralsLoaded && myReferrals.length === 0 ? (
            <div className="text-center py-10 px-4 bg-slate-50/80 rounded-2xl border border-dashed border-slate-200">
              <div className="w-14 h-14 rounded-2xl bg-purple-50 text-[#AF2EBF] mx-auto flex items-center justify-center mb-3">
                <Users className="w-7 h-7" />
              </div>
              <h4 className="text-sm font-black text-slate-800">No referrals yet</h4>
              <p className="text-xs text-slate-500 max-w-xs mx-auto mt-1 leading-relaxed">
                {isReferralActive ? (
                  <>
                    Share your code <strong className="font-mono text-[#AF2EBF] font-black">{referralCode}</strong> to start earning ₦{amountPerReferral.toLocaleString()}
                  </>
                ) : (
                  <>Referral paused by Admin</>
                )}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={!referralCode}
                  onClick={handleCopy}
                  className="px-4 py-2 bg-[#AF2EBF] hover:bg-[#9421A5] text-white rounded-xl text-xs font-black transition shadow-xs inline-flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Code & Link</span>
                </button>
                <a
                  href={referralCode ? whatsappShareUrl : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`px-4 py-2 bg-[#25D366] hover:bg-[#20ba5a] text-white rounded-xl text-xs font-black transition shadow-xs inline-flex items-center gap-1.5 active:scale-95 ${
                    !referralCode ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share on WhatsApp</span>
                </a>
              </div>
            </div>
          ) : filteredReferrals.length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-xs">
              No referrals found in this view.
            </div>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {filteredReferrals.map((ref) => {
                const isQual = isReferralPaidOrQualified(ref);
                const earnedAmt = Number(ref.amount || amountPerReferral);
                return (
                  <div
                    key={ref.id}
                    className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-100 hover:bg-purple-50/20 transition text-xs"
                  >
                    <div className="space-y-0.5">
                      <h4 className="font-bold text-slate-900">
                        {ref.referred_name || 'Naznet Member'}
                      </h4>
                      <p className="text-[10px] text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{ref.date}</span>
                        {ref.referred_phone && (
                          <span className="font-mono text-slate-400 ml-1">
                            • {ref.referred_phone}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="text-right space-y-1">
                      {isQual ? (
                        <div>
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700 uppercase">
                            Qualified
                          </span>
                          <span className="block font-black text-emerald-600 text-xs mt-0.5">
                            +₦{earnedAmt.toLocaleString()}
                          </span>
                        </div>
                      ) : (
                        <div>
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-700 uppercase">
                            Pending
                          </span>
                          <span className="block font-bold text-amber-600 text-[10px] mt-0.5">
                            ₦{earnedAmt.toLocaleString()} (Awaiting 1st buy)
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Withdrawal Confirmation Dialog Modal */}
      {showWithdrawDialog && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-5 w-full max-w-sm shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="text-center">
              <div className="w-12 h-12 rounded-2xl bg-purple-50 text-[#AF2EBF] mx-auto flex items-center justify-center mb-2">
                <Wallet className="w-6 h-6" />
              </div>
              <h3 className="text-base font-black text-slate-900">Withdraw Referral Balance</h3>
              <p className="text-xs text-slate-500 mt-1">
                Move your referral earnings directly into your primary VTU wallet balance.
              </p>
            </div>

            {withdrawErrorMsg && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
                {withdrawErrorMsg}
              </div>
            )}

            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 space-y-1.5">
              <div className="flex justify-between text-xs text-slate-600">
                <span>Available Referral Balance:</span>
                <span className="font-bold text-slate-900">₦{balance.toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600">
                <span>Current Main Wallet:</span>
                <span className="font-bold text-slate-900">₦{user.walletBalance.toLocaleString()}</span>
              </div>
              <div className="pt-1.5 border-t border-slate-200 flex justify-between text-xs font-black text-[#AF2EBF]">
                <span>New Main Wallet Balance:</span>
                <span>₦{(user.walletBalance + balance).toLocaleString()}</span>
              </div>
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowWithdrawDialog(false)}
                className="flex-1 py-3 text-xs font-bold rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteWithdraw}
                className="flex-1 py-3 text-xs font-black rounded-xl bg-[#AF2EBF] hover:bg-[#9421A5] text-white transition shadow-md shadow-purple-600/30"
              >
                Confirm Transfer
              </button>
            </div>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
};
