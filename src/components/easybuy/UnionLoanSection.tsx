import React, { useEffect, useState, useCallback } from 'react';
import {
  Users,
  Plus,
  Search,
  Star,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Loader2,
  Trash2,
  X,
  ShoppingBag,
  UserPlus,
  RefreshCw,
  Crown,
  Lock,
} from 'lucide-react';
import {
  EasyBuyLeaderDashboardResponse,
  EasyBuyLimitUsage,
  EasyBuySettings,
  EasyBuyUnion,
  LookupMemberResult,
  getUserLoanLimit,
} from '../../utils/easyBuyStorage';
import {
  addMemberToUnionOnServer,
  createEasyBuyUnionOnServer,
  fetchEasyBuyUnionsFromServer,
  fetchUnionLeaderDashboard,
  lookupUnionMemberByUid,
  removePendingUnionMemberOnServer,
  respondToUnionInviteOnServer,
} from '../../lib/easyBuyApi';

interface CurrentUserInfo {
  userId: string;
  uid: string;
  name: string;
  phone: string;
  photo?: string;
  stars: number;
  level: string;
}

interface UnionLoanSectionProps {
  currentUser: CurrentUserInfo;
  isGuest: boolean;
  settings: EasyBuySettings;
  limitUsage?: EasyBuyLimitUsage;
  onRequireLogin: () => void;
  onSelectActiveUnionToShop: (union: EasyBuyUnion) => void;
  onNotify?: (msg: string) => void;
}

const renderStars = (count: number, sizeClass = 'w-3 h-3') => (
  <span className="inline-flex items-center gap-0.5">
    {[1, 2, 3, 4, 5].map((i) => (
      <Star
        key={i}
        className={`${sizeClass} ${
          i <= count ? 'text-[#FFD700] fill-[#FFD700]' : 'text-white/30 fill-transparent'
        }`}
      />
    ))}
  </span>
);

export const UnionLoanSection: React.FC<UnionLoanSectionProps> = ({
  currentUser,
  isGuest,
  settings,
  limitUsage,
  onRequireLogin,
  onSelectActiveUnionToShop,
  onNotify,
}) => {
  const [unions, setUnions] = useState<EasyBuyUnion[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [highlightedUnionId, setHighlightedUnionId] = useState<string | null>(null);
  const [busyUnionId, setBusyUnionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create Union Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [unionName, setUnionName] = useState('');
  const [uidInput, setUidInput] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState<LookupMemberResult | null>(null);
  const [addedMembers, setAddedMembers] = useState<LookupMemberResult[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Add / Replacement member modal for Leader (works on BOTH forming & ACTIVE unions!)
  const [addingToUnion, setAddingToUnion] = useState<EasyBuyUnion | null>(null);
  const [replaceUid, setReplaceUid] = useState('');
  const [replaceLookup, setReplaceLookup] = useState<LookupMemberResult | null>(null);
  const [replaceLookingUp, setReplaceLookingUp] = useState(false);
  const [replaceSubmitting, setReplaceSubmitting] = useState(false);
  const [removingMemberKey, setRemovingMemberKey] = useState<string | null>(null);

  // LEADER-ONLY DASHBOARD DATA (Strictly fetched & rendered ONLY for unions where currentUser is Creator/Leader)
  const [leaderDashboards, setLeaderDashboards] = useState<
    Record<string, EasyBuyLeaderDashboardResponse>
  >({});
  const [leaderDashLoading, setLeaderDashLoading] = useState<Record<string, boolean>>({});

  const userLimit = getUserLoanLimit(currentUser.stars, settings);

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    onNotify?.(text);
    setTimeout(() => setFeedback((prev) => (prev?.text === text ? null : prev)), 4500);
  };

  const isMe = useCallback(
    (m: { userId: string; uid: string; phone: string }) => {
      const myPhone = currentUser.phone.replace(/\D/g, '').slice(-10);
      return (
        (Boolean(currentUser.userId) && m.userId === currentUser.userId) ||
        (Boolean(currentUser.uid) && m.uid.toUpperCase() === currentUser.uid.toUpperCase()) ||
        (Boolean(myPhone) && m.phone.replace(/\D/g, '').endsWith(myPhone))
      );
    },
    [currentUser.userId, currentUser.uid, currentUser.phone]
  );

  const loadLeaderDashboardForUnion = useCallback(async (unionId: string) => {
    setLeaderDashLoading((prev) => ({ ...prev, [unionId]: true }));
    const res = await fetchUnionLeaderDashboard(unionId);
    setLeaderDashLoading((prev) => ({ ...prev, [unionId]: false }));
    if (res.ok && res.data) {
      setLeaderDashboards((prev) => ({ ...prev, [unionId]: res.data! }));
    }
  }, []);

  const loadUnions = useCallback(async () => {
    if (isGuest) {
      setUnions([]);
      setLeaderDashboards({});
      setHasLoadedOnce(true);
      return;
    }
    setLoading(true);
    try {
      const list = await fetchEasyBuyUnionsFromServer({
        userId: currentUser.userId,
        uid: currentUser.uid,
        phone: currentUser.phone,
      });
      setUnions(list);

      // Strictly fetch Leader Dashboard ONLY for unions where currentUser is the Leader
      const ledUnions = list.filter((u) =>
        isMe({ userId: u.creatorUserId, uid: u.creatorUid, phone: u.creatorPhone })
      );
      await Promise.all(ledUnions.map((u) => loadLeaderDashboardForUnion(u.id)));
    } finally {
      setLoading(false);
      setHasLoadedOnce(true);
    }
  }, [isGuest, currentUser.userId, currentUser.uid, currentUser.phone, isMe, loadLeaderDashboardForUnion]);

  useEffect(() => {
    loadUnions();
    const handler = () => loadUnions();
    window.addEventListener('naznet_easybuy_updated', handler);
    return () => window.removeEventListener('naznet_easybuy_updated', handler);
  }, [loadUnions]);

  // Auto-fetch user on UID input (debounced) inside Create Union modal
  useEffect(() => {
    if (!createOpen) return;
    const clean = uidInput.trim();
    if (clean.length < 4) {
      setLookupResult(null);
      return;
    }
    const timer = setTimeout(async () => {
      setLookingUp(true);
      const res = await lookupUnionMemberByUid(clean);
      setLookupResult(res);
      setLookingUp(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [uidInput, createOpen]);

  // Auto-fetch user on UID input inside Replacement Member modal
  useEffect(() => {
    if (!addingToUnion) return;
    const clean = replaceUid.trim();
    if (clean.length < 4) {
      setReplaceLookup(null);
      return;
    }
    const timer = setTimeout(async () => {
      setReplaceLookingUp(true);
      const res = await lookupUnionMemberByUid(clean);
      setReplaceLookup(res);
      setReplaceLookingUp(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [replaceUid, addingToUnion]);

  const handleManualLookup = async () => {
    if (!uidInput.trim()) return;
    setLookingUp(true);
    const res = await lookupUnionMemberByUid(uidInput.trim());
    setLookupResult(res);
    setLookingUp(false);
  };

  const handleAddMemberToDraft = () => {
    if (!lookupResult || !lookupResult.found) return;
    setCreateError(null);

    if (lookupResult.stars < 2) {
      setCreateError(
        `User Not Eligible - User has ${lookupResult.stars} Star, Minimum is 2 Stars to join Union`
      );
      return;
    }
    if (
      lookupResult.uid.toUpperCase() === currentUser.uid.toUpperCase() ||
      (lookupResult.userId && lookupResult.userId === currentUser.userId)
    ) {
      setCreateError('You are already Member 1 (Union Admin). Add another member.');
      return;
    }
    if (addedMembers.some((m) => m.uid.toUpperCase() === lookupResult.uid.toUpperCase())) {
      setCreateError(`${lookupResult.name} is already added to this Union.`);
      return;
    }

    setAddedMembers((prev) => [...prev, lookupResult]);
    setUidInput('');
    setLookupResult(null);
  };

  const totalDraftMembers = 1 + addedMembers.length;

  const handleCreateUnionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    if (currentUser.stars < 2) {
      setCreateError(
        `User Not Eligible - You have ${currentUser.stars} Star, Minimum is 2 Stars to create a Union.`
      );
      return;
    }
    if (!unionName.trim() || unionName.trim().length < 3) {
      setCreateError('Please enter a Union Name (e.g. Kano Traders Union).');
      return;
    }
    if (totalDraftMembers < 5) {
      setCreateError(`Add at least 5 members - Currently ${totalDraftMembers}/5`);
      return;
    }

    setCreating(true);
    const res = await createEasyBuyUnionOnServer({
      name: unionName.trim(),
      creator: currentUser,
      memberUids: addedMembers.map((m) => m.uid),
    });
    setCreating(false);

    if (!res.success) {
      setCreateError(res.message || 'Could not create union.');
      return;
    }

    setCreateOpen(false);
    setUnionName('');
    setUidInput('');
    setLookupResult(null);
    setAddedMembers([]);
    notify('ok', res.message || 'Union created and invitations sent!');
    loadUnions();
  };

  const handleRespondInvite = async (unionId: string, decision: 'approve' | 'reject') => {
    setBusyUnionId(unionId);
    const res = await respondToUnionInviteOnServer(unionId, {
      decision,
      userId: currentUser.userId,
      uid: currentUser.uid,
      phone: currentUser.phone,
    });
    setBusyUnionId(null);
    if (!res.success) {
      notify('err', res.message || 'Action failed');
    } else {
      notify('ok', res.message || 'Updated!');
      loadUnions();
    }
  };

  const handleAddReplacementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingToUnion || !replaceLookup?.found || !replaceLookup.eligible) return;
    setReplaceSubmitting(true);
    const res = await addMemberToUnionOnServer(addingToUnion.id, {
      creatorUserId: currentUser.userId,
      creatorUid: currentUser.uid,
      creatorPhone: currentUser.phone,
      memberUid: replaceLookup.uid,
    });
    setReplaceSubmitting(false);
    if (!res.success) {
      notify('err', res.message || 'Could not add member');
    } else {
      notify('ok', res.message || 'Invitation sent to member!');
      setAddingToUnion(null);
      setReplaceUid('');
      setReplaceLookup(null);
      loadUnions();
    }
  };

  const handleManualReplaceLookup = async () => {
    if (!replaceUid.trim()) return;
    setReplaceLookingUp(true);
    const res = await lookupUnionMemberByUid(replaceUid.trim());
    setReplaceLookup(res);
    setReplaceLookingUp(false);
  };

  const handleRemovePendingMember = async (unionId: string, memberUid: string) => {
    const key = `${unionId}:${memberUid}`;
    setRemovingMemberKey(key);
    const res = await removePendingUnionMemberOnServer(unionId, memberUid);
    setRemovingMemberKey(null);
    if (!res.success) {
      notify('err', res.message || 'Could not remove pending member.');
    } else {
      notify('ok', res.message || 'Pending invite removed.');
      loadUnions();
    }
  };

  const isLiveUnionStatus = (status: string) =>
    status !== 'rejected' && status !== 'closed';

  // PART 1: ONE GROUP PER USER — Detect State A (Leader), State B (Member), or State C (No Union)
  const myCreatedUnion = unions.find(
    (u) =>
      isLiveUnionStatus(u.status) &&
      isMe({ userId: u.creatorUserId, uid: u.creatorUid, phone: u.creatorPhone })
  );
  const myJoinedUnion = !myCreatedUnion
    ? unions.find(
        (u) =>
          isLiveUnionStatus(u.status) &&
          u.members.some((m) => isMe(m) && !m.isCreator && m.inviteStatus !== 'rejected')
      )
    : undefined;

  const scrollToUnionCard = (unionId: string) => {
    setHighlightedUnionId(unionId);
    const el = document.getElementById(`union-card-${unionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(() => {
      setHighlightedUnionId((prev) => (prev === unionId ? null : prev));
    }, 2400);
  };

  const pendingInvites = unions.filter(
    (u) =>
      isLiveUnionStatus(u.status) &&
      u.members.some((m) => isMe(m) && !m.isCreator && m.inviteStatus === 'pending')
  );

  if (isGuest) {
    return (
      <div className="p-4">
        <div className="bg-[#23143f] border border-purple-700/60 rounded-3xl p-6 text-center space-y-3">
          <Users className="w-10 h-10 text-amber-400 mx-auto" />
          <h3 className="text-sm font-black text-white">Group Buy • Installment Goods</h3>
          <p className="text-xs text-purple-200 leading-relaxed">
            Team up with 5+ trusted Naznet members (minimum 2 Stars each) to form an approved Group Buy circle and purchase goods on Pay Small Small weekly installments based on your personal star Goods Credit.
          </p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] text-white text-xs font-black cursor-pointer"
          >
            Sign In to Create or Join a Group Buy
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3 space-y-3">
      {/* Feedback banner */}
      {feedback && (
        <div
          className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/70 border-rose-500/50 text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Top Union Header + Create Union Loan CTA */}
      <div className="p-4 rounded-2xl bg-gradient-to-br from-[#2a1452] via-[#211042] to-[#170b30] border border-purple-700/60 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1">
              <Users className="w-3.5 h-3.5" />
              Group Buy
            </span>
            <h2 className="text-sm font-black text-white mt-0.5">
              Trusted Group Backing (Min. 5 Members)
            </h2>
            <p className="text-[11px] text-purple-200 mt-1">
              Your UID: <strong className="font-mono text-amber-300">{currentUser.uid}</strong> •{' '}
              {currentUser.stars} {currentUser.stars === 1 ? 'Star' : 'Stars'} ({currentUser.level})
            </p>
            <p className="text-[11px] text-emerald-300 font-bold mt-0.5">
              {userLimit.eligible
                ? limitUsage
                  ? `Goods Credit: ₦${limitUsage.maxLimit.toLocaleString('en-NG')} | Goods Taken: ₦${limitUsage.usedLimit.toLocaleString('en-NG')}${
                      limitUsage.usedBreakdownText ? ` ${limitUsage.usedBreakdownText}` : ''
                    } | ${
                      limitUsage.remainingLimit > 0
                        ? `You can still buy goods worth: ₦${limitUsage.remainingLimit.toLocaleString('en-NG')}`
                        : 'You can still buy goods worth: ₦0 - Complete payment to unlock'
                    }`
                  : `Your Personal Goods Credit: ₦${userLimit.minAmount.toLocaleString('en-NG')} – ₦${userLimit.maxAmount.toLocaleString('en-NG')}`
                : '1 Star: Not Eligible (Upgrade to 2 Stars to join Group Buy)'}
            </p>
          </div>
          <button
            type="button"
            onClick={loadUnions}
            className="p-2 rounded-xl bg-purple-950/80 border border-purple-800 text-purple-200 hover:text-white cursor-pointer"
            title="Refresh Unions"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* PART 1: ONE GROUP PER USER — State A / State B hide Create Union button; ONLY State C sees it */}
        {!hasLoadedOnce && loading ? (
          <div className="py-2.5 rounded-xl bg-purple-950/60 border border-purple-800/50 text-purple-300 text-xs font-bold flex items-center justify-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Checking your union status...</span>
          </div>
        ) : myCreatedUnion ? (
          <div className="p-3 rounded-xl bg-[#180a2e] border border-[#FFD700]/50 space-y-2">
            <div className="flex items-start gap-2">
              <Crown className="w-4 h-4 text-[#FFD700] shrink-0 mt-0.5" />
              <p className="text-[11px] font-bold text-purple-100 leading-snug">
                You already lead union{' '}
                <strong className="text-[#FFD700]">{myCreatedUnion.name}</strong> — You cannot
                create another union until you close / leave this one.
              </p>
            </div>
            <button
              type="button"
              onClick={() => scrollToUnionCard(myCreatedUnion.id)}
              className="w-full py-2 rounded-xl bg-purple-800/80 hover:bg-purple-700 border border-[#FFD700]/40 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-[#FFD700]" />
              <span>View My Union</span>
            </button>
          </div>
        ) : myJoinedUnion ? (
          <div className="p-3 rounded-xl bg-[#180a2e] border border-purple-500/50 space-y-2">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <p className="text-[11px] font-bold text-purple-100 leading-snug">
                You are already a member of union{' '}
                <strong className="text-amber-300">{myJoinedUnion.name}</strong> (Leader:{' '}
                <strong className="text-white">{myJoinedUnion.creatorName}</strong>) — You cannot
                create your own union while you are in another union.
              </p>
            </div>
            <button
              type="button"
              onClick={() => scrollToUnionCard(myJoinedUnion.id)}
              className="w-full py-2 rounded-xl bg-purple-800/80 hover:bg-purple-700 border border-purple-500/50 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-emerald-300" />
              <span>View My Union</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#FF7A00] to-amber-500 hover:brightness-110 text-white text-xs font-black shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Group Buy</span>
          </button>
        )}
      </div>

      {/* Pending Invitations Section */}
      {pendingInvites.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[11px] font-black uppercase tracking-wider text-amber-300">
            Union Invitations ({pendingInvites.length})
          </h3>
          {pendingInvites.map((u) => (
            <div
              key={`inv-${u.id}`}
              className="p-3.5 rounded-2xl bg-amber-950/35 border border-amber-500/50 space-y-2.5"
            >
              <p className="text-xs font-black text-white">
                You were invited to <span className="text-amber-300">{u.name}</span> by{' '}
                <span className="text-purple-200">{u.creatorName}</span>
              </p>
              <p className="text-[10px] text-purple-200">
                {u.status === 'active'
                  ? `Union "${u.name}" is already ACTIVE (${u.members.filter((m) => m.inviteStatus === 'approved').length} members). Tap Approve to join immediately!`
                  : `${u.members.length} members in group • Once all ${u.minMembers}+ members approve, Admin will activate the Union.`}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyUnionId === u.id}
                  onClick={() => handleRespondInvite(u.id, 'approve')}
                  className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Accept</span>
                </button>
                <button
                  type="button"
                  disabled={busyUnionId === u.id}
                  onClick={() => handleRespondInvite(u.id, 'reject')}
                  className="flex-1 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-50 text-white text-xs font-black inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Reject</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* My Unions List */}
      <div className="space-y-2.5">
        <h3 className="text-[11px] font-black uppercase tracking-wider text-purple-300">
          My Unions ({unions.length})
        </h3>
        {loading && unions.length === 0 ? (
          <div className="p-8 text-center text-xs text-purple-300 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading unions...</span>
          </div>
        ) : unions.length === 0 ? (
          <div className="p-6 text-center rounded-2xl bg-[#23143f]/70 border border-purple-900/50 space-y-1.5">
            <Users className="w-8 h-8 text-purple-400 mx-auto opacity-60" />
            <p className="text-xs font-bold text-white">No Group Buy Circles Yet</p>
            <p className="text-[11px] text-purple-300">
              Tap <strong>+ Create Group Buy</strong> above and invite at least 4 eligible members (5 total with you).
            </p>
          </div>
        ) : (
          unions.map((u) => {
            const approvedCount = u.members.filter((m) => m.inviteStatus === 'approved').length;
            const amCreator = isMe({
              userId: u.creatorUserId,
              uid: u.creatorUid,
              phone: u.creatorPhone,
            });
            const needsMoreMembers = u.members.length < u.minMembers;

            return (
              <div
                key={u.id}
                id={`union-card-${u.id}`}
                className={`p-3.5 rounded-2xl bg-[#23143f] border space-y-3 transition-all ${
                  highlightedUnionId === u.id
                    ? 'border-[#FFD700] ring-2 ring-[#FFD700]/40'
                    : 'border-purple-800/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-black text-white">{u.name}</h4>
                    <p className="text-[10px] text-purple-300">
                      Admin: {u.creatorName} • {approvedCount}/{u.members.length} Approved (Min {u.minMembers})
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase shrink-0 ${
                      u.status === 'active'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : u.status === 'pending_admin'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : u.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : 'bg-purple-500/20 text-purple-200 border border-purple-500/40'
                    }`}
                  >
                    {u.status === 'active'
                      ? 'ACTIVE'
                      : u.status === 'pending_admin'
                      ? 'Pending Admin Approval'
                      : u.status === 'rejected'
                      ? 'Rejected'
                      : 'Waiting Members'}
                  </span>
                </div>

                {u.status === 'pending_admin' && (
                  <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-200 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      <strong>All Approved - Pending Admin Approval.</strong> Members can apply once Admin activates this Union.
                    </span>
                  </div>
                )}

                {u.status === 'rejected' && u.rejectionReason && (
                  <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-[11px] text-rose-200">
                    <strong>Rejected by Admin:</strong> {u.rejectionReason}
                  </div>
                )}

                {/* Leader Bar: Add Member button (available EVEN WHEN UNION IS ACTIVE!) */}
                {amCreator && u.status !== 'rejected' && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#190c30] border border-purple-700/60">
                    <div className="min-w-0">
                      <p className="text-[10px] font-black text-amber-300 flex items-center gap-1">
                        <Crown className="w-3.5 h-3.5" />
                        <span>Union Leader Controls</span>
                      </p>
                      <p className="text-[10px] text-purple-300">
                        {needsMoreMembers
                          ? `Needs ${u.minMembers - u.members.length} more member(s) to reach ${u.minMembers}.`
                          : u.status === 'active'
                          ? 'You can invite additional members (6th, 7th, etc.) anytime.'
                          : 'Invite eligible members (2+ Stars) by UID.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingToUnion(u);
                        setReplaceUid('');
                        setReplaceLookup(null);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-black shrink-0 cursor-pointer inline-flex items-center gap-1 shadow-sm"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>+ Add Member</span>
                    </button>
                  </div>
                )}

                {/* Member Roster (Visible to all members — NO financial/payment info leaked here!) */}
                <div className="space-y-1.5">
                  {u.members.map((m) => {
                    const canRemovePending =
                      amCreator && !m.isCreator && m.inviteStatus === 'pending';
                    const rmKey = `${u.id}:${m.uid}`;
                    return (
                      <div
                        key={`${u.id}-${m.uid}`}
                        className="px-2.5 py-1.5 rounded-xl bg-[#190c30] border border-purple-900/50 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {m.photo ? (
                            <img
                              src={m.photo}
                              alt={m.name}
                              className="w-7 h-7 rounded-full object-cover border border-purple-600/50 shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-purple-800/70 flex items-center justify-center text-[10px] font-black text-white shrink-0">
                              {m.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-white truncate">
                              {m.name} {m.isCreator ? '(Leader)' : ''}
                            </p>
                            <div className="flex items-center gap-1.5 text-[10px] text-purple-300">
                              <span className="font-mono">{m.uid}</span>
                              <span>•</span>
                              {renderStars(m.stars, 'w-2.5 h-2.5')}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                              m.inviteStatus === 'approved'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {m.inviteStatus === 'approved' ? 'Approved' : 'Pending Invite'}
                          </span>
                          {canRemovePending && (
                            <button
                              type="button"
                              disabled={removingMemberKey === rmKey}
                              onClick={() => handleRemovePendingMember(u.id, m.uid)}
                              title="Cancel pending invite"
                              className="p-1 rounded-lg bg-rose-950/80 border border-rose-600/40 text-rose-300 hover:bg-rose-700 hover:text-white cursor-pointer"
                            >
                              {removingMemberKey === rmKey ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* ================= PART 1: LEADER DASHBOARD — STRICTLY LEADER ONLY ================= */}
                {amCreator && (
                  <div className="p-3 rounded-2xl bg-[#130826] border-2 border-[#FFD700]/50 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFD700]/15 border border-[#FFD700]/40 text-[#FFD700] text-[9px] font-black uppercase tracking-wider">
                          <Lock className="w-2.5 h-2.5" />
                          <span>LEADER DASHBOARD — ONLY YOU CAN SEE THIS</span>
                        </span>
                        <p className="text-[10px] text-purple-300 mt-1">
                          {leaderDashboards[u.id]?.scheduleRule ||
                            'Weekly Due = 7 days from EasyBuy Approval Date'}{' '}
                          • Grace Period:{' '}
                          <strong className="text-amber-300">
                            {leaderDashboards[u.id]?.overdueGraceHours ?? settings.overdueGraceHours ?? 2}h
                          </strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadLeaderDashboardForUnion(u.id)}
                        className="p-1.5 rounded-lg bg-purple-950 border border-purple-700/60 text-purple-200 hover:text-white cursor-pointer"
                        title="Refresh Payment Status"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            leaderDashLoading[u.id] ? 'animate-spin' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {leaderDashLoading[u.id] && !leaderDashboards[u.id] ? (
                      <div className="py-5 text-center text-[11px] text-purple-300 flex items-center justify-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Loading member installment statuses...</span>
                      </div>
                    ) : leaderDashboards[u.id] ? (
                      <>
                        {/* Summary Cards */}
                        <div className="grid grid-cols-2 gap-2">
                          <div className="p-2.5 rounded-xl bg-[#1d0e38] border border-purple-800/60">
                            <span className="text-[9px] uppercase font-bold text-purple-300 block">
                              Total Expected This Week
                            </span>
                            <span className="text-xs font-black text-white font-mono">
                              ₦{leaderDashboards[u.id].summary.totalExpected.toLocaleString('en-NG')}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40">
                            <span className="text-[9px] uppercase font-bold text-emerald-300 block">
                              Collected
                            </span>
                            <span className="text-xs font-black text-emerald-300 font-mono">
                              ₦{leaderDashboards[u.id].summary.totalCollected.toLocaleString('en-NG')}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40">
                            <span className="text-[9px] uppercase font-bold text-amber-300 block">
                              Outstanding
                            </span>
                            <span className="text-xs font-black text-amber-300 font-mono">
                              ₦{leaderDashboards[u.id].summary.totalOutstanding.toLocaleString('en-NG')}
                            </span>
                          </div>
                          <div
                            className={`p-2.5 rounded-xl border ${
                              leaderDashboards[u.id].summary.overdueCount > 0
                                ? 'bg-rose-950/70 border-rose-500'
                                : 'bg-[#1d0e38] border-purple-800/60'
                            }`}
                          >
                            <span
                              className={`text-[9px] uppercase font-bold block ${
                                leaderDashboards[u.id].summary.overdueCount > 0
                                  ? 'text-rose-200'
                                  : 'text-purple-300'
                              }`}
                            >
                              Overdue Members
                            </span>
                            <span
                              className={`text-xs font-black font-mono ${
                                leaderDashboards[u.id].summary.overdueCount > 0
                                  ? 'text-rose-400'
                                  : 'text-emerald-300'
                              }`}
                            >
                              {leaderDashboards[u.id].summary.overdueCount}
                            </span>
                          </div>
                        </div>

                        {/* Overdue Alert Banner */}
                        {leaderDashboards[u.id].summary.overdueCount > 0 && (
                          <div className="p-2.5 rounded-xl bg-rose-950/85 border border-rose-500 text-rose-100 text-[11px] font-black flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                            <span>
                              ⚠️ {leaderDashboards[u.id].summary.overdueCount}{' '}
                              {leaderDashboards[u.id].summary.overdueCount === 1
                                ? 'Member'
                                : 'Members'}{' '}
                              Overdue — Missed Individual Payment Schedule
                            </span>
                          </div>
                        )}

                        {/* Leader Payment Tracking Table — 4 Columns: Member | Due Date & Time | Amount Due | Status */}
                        <div className="rounded-xl border border-purple-800/70 overflow-x-auto">
                          <table className="w-full text-left text-[10px] min-w-[440px]">
                            <thead>
                              <tr className="bg-[#231042] text-purple-300 uppercase text-[9px] font-black border-b border-purple-800/60">
                                <th className="py-2 px-2.5">Member</th>
                                <th className="py-2 px-2">Due Date &amp; Time</th>
                                <th className="py-2 px-2 text-right">Amount Due</th>
                                <th className="py-2 px-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-purple-900/50">
                              {leaderDashboards[u.id].members.map((row) => (
                                <tr
                                  key={`ld-${u.id}-${row.uid}`}
                                  className={
                                    row.isOverdue
                                      ? 'bg-rose-950/80'
                                      : 'bg-[#180a2e] hover:bg-[#221040]'
                                  }
                                >
                                  <td className="py-2.5 px-2.5">
                                    <span
                                      className={`block leading-snug text-[11px] ${
                                        row.isOverdue
                                          ? 'text-rose-400 font-black'
                                          : 'text-white font-bold'
                                      }`}
                                    >
                                      {row.name}
                                      {row.isCreator ? ' (You - Leader)' : ''}
                                    </span>
                                    <span className="block text-[9px] text-purple-300 font-mono mt-0.5">
                                      {row.uid} • <span className="text-amber-300">{row.stars} ★</span>
                                    </span>
                                    {row.isOverdue && (
                                      <span className="inline-block mt-1 text-[8.5px] font-black text-rose-100 bg-rose-600/90 px-1.5 py-0.5 rounded">
                                        ⚠️ WARNING - OVERDUE - Missed Payment Due: {row.nextDueLabel}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2 whitespace-nowrap">
                                    <span
                                      className={`font-bold text-[10px] ${
                                        row.isOverdue
                                          ? 'text-rose-300'
                                          : row.nextDueLabel !== '-'
                                          ? 'text-purple-100'
                                          : 'text-purple-400'
                                      }`}
                                    >
                                      {row.nextDueLabel}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-2 text-right whitespace-nowrap">
                                    <span className="font-mono font-black text-white block">
                                      ₦{row.amountDue.toLocaleString('en-NG')}
                                    </span>
                                    {row.lastPaidDate && (
                                      <span className="text-[8.5px] text-purple-300 font-mono block">
                                        Paid: {new Date(row.lastPaidDate).toLocaleDateString('en-GB')}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2.5 whitespace-nowrap">
                                    {row.statusForThisWeek === 'paid_on_time' ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-black text-[9px]">
                                        ✅ PAID ON TIME
                                      </span>
                                    ) : row.statusForThisWeek === 'paid' ? (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-black text-[9px]">
                                        ✅ PAID
                                      </span>
                                    ) : row.statusForThisWeek === 'overdue' ? (
                                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-black text-[9px]">
                                        ❌ NOT PAID
                                      </span>
                                    ) : row.statusForThisWeek === 'pending' ? (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 font-black text-[9px]">
                                        ⏳ {row.isInGracePeriod ? 'Grace Period' : 'Pending'} - Due: {row.nextDueLabel}
                                      </span>
                                    ) : (
                                      <span className="text-purple-400 font-semibold text-[9px]">
                                        No Active EasyBuy
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : (
                      <p className="text-[11px] text-purple-300">
                        Tap refresh above to load member weekly installment status.
                      </p>
                    )}
                  </div>
                )}

                {/* Action button when ACTIVE */}
                {u.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => onSelectActiveUnionToShop(u)}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>Buy Goods with {u.name}</span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ================= CREATE UNION MODAL ================= */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-[#1a0f2e] border border-purple-700/60 rounded-t-3xl sm:rounded-3xl w-full max-w-sm max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-[#130924] border-b border-purple-800/50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-400" />
                <h3 className="text-xs font-black text-white">Create Group Buy</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-7 h-7 rounded-full bg-purple-950 flex items-center justify-center text-purple-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUnionSubmit} className="p-4 overflow-y-auto space-y-3.5">
              {/* Union Name */}
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-purple-200">Union Name *</label>
                <input
                  type="text"
                  required
                  value={unionName}
                  onChange={(e) => setUnionName(e.target.value)}
                  placeholder="e.g. Kano Traders Union"
                  className="w-full bg-[#251545] border border-purple-800/80 rounded-xl px-3 py-2 text-xs text-white placeholder-purple-400/60 focus:outline-none focus:border-purple-500"
                />
              </div>

              {/* Add Members by UID */}
              <div className="space-y-2">
                <label className="text-[10px] font-bold text-purple-200">
                  Add Members by UID (Min. 2 Stars Each)
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-purple-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={uidInput}
                      onChange={(e) => setUidInput(e.target.value.toUpperCase())}
                      placeholder="Enter Member UID - e.g NAZ-818899"
                      className="w-full bg-[#251545] border border-purple-800/80 rounded-xl pl-8 pr-3 py-2 text-xs font-mono text-white placeholder-purple-400/50 focus:outline-none focus:border-purple-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleManualLookup}
                    disabled={lookingUp || !uidInput.trim()}
                    className="px-3 py-2 rounded-xl bg-purple-700 hover:bg-purple-600 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                  >
                    {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Find'}
                  </button>
                </div>

                {/* Auto-fetched Member Preview Card */}
                {lookupResult && (
                  <div
                    className={`p-3 rounded-2xl border space-y-2 ${
                      !lookupResult.found || !lookupResult.eligible
                        ? 'bg-rose-950/60 border-rose-500/50'
                        : 'bg-emerald-950/50 border-emerald-500/50'
                    }`}
                  >
                    {!lookupResult.found ? (
                      <p className="text-xs font-bold text-rose-300">
                        {lookupResult.message || 'User not found.'}
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center gap-2.5">
                          {lookupResult.photo ? (
                            <img
                              src={lookupResult.photo}
                              alt={lookupResult.name}
                              className="w-10 h-10 rounded-full object-cover border border-white/20 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-purple-800 flex items-center justify-center text-xs font-black text-white shrink-0">
                              {lookupResult.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-black text-white truncate">
                              {lookupResult.name} — {lookupResult.stars}{' '}
                              {lookupResult.stars === 1 ? 'Star' : 'Stars'} ({lookupResult.level})
                            </p>
                            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                              {renderStars(lookupResult.stars, 'w-3 h-3')}
                              <span className="text-[10px] font-mono text-purple-200">
                                ({lookupResult.uid})
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Debug breakdown: Total Transactions & Total Referrals */}
                        <div className="grid grid-cols-2 gap-1.5 text-[10px] bg-black/30 rounded-xl px-2.5 py-1.5 border border-white/10">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-purple-300">Total Transactions:</span>
                            <span className="font-black text-white">
                              {lookupResult.totalTransactions ?? lookupResult.txCount ?? 0}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-purple-300">Total Referrals:</span>
                            <span className="font-black text-white">
                              {lookupResult.totalReferrals ?? 0}
                            </span>
                          </div>
                        </div>

                        {lookupResult.stars < 2 ? (
                          <div className="p-2 rounded-xl bg-rose-900/60 text-rose-100 text-[11px] font-black flex items-center gap-1.5">
                            <XCircle className="w-4 h-4 text-rose-300 shrink-0" />
                            <span>
                              User Not Eligible - User has {lookupResult.stars}{' '}
                              {lookupResult.stars === 1 ? 'Star' : 'Stars'}, Minimum is 2 Stars to join Union
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black text-emerald-300 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Eligible
                            </span>
                            <button
                              type="button"
                              onClick={handleAddMemberToDraft}
                              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black cursor-pointer"
                            >
                              + Add to Union
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Members Counter & List */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-purple-200">Union Members</span>
                  <span
                    className={`font-black ${
                      totalDraftMembers >= 5 ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {totalDraftMembers} / 5 Minimum
                  </span>
                </div>

                {/* Member 1: Creator */}
                <div className="px-3 py-2 rounded-xl bg-purple-950/70 border border-purple-700/60 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-white">
                      1. {currentUser.name} <span className="text-amber-300">(Admin / You)</span>
                    </p>
                    <div className="flex items-center gap-1.5 text-[10px] text-purple-300">
                      <span className="font-mono">{currentUser.uid}</span>
                      <span>•</span>
                      {renderStars(currentUser.stars, 'w-2.5 h-2.5')}
                    </div>
                  </div>
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                </div>

                {/* Added Members */}
                {addedMembers.map((m, idx) => (
                  <div
                    key={m.uid}
                    className="px-3 py-2 rounded-xl bg-[#251545] border border-purple-800/60 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">
                        {idx + 2}. {m.name}
                      </p>
                      <div className="flex items-center gap-1.5 text-[10px] text-purple-300">
                        <span className="font-mono">{m.uid}</span>
                        <span>•</span>
                        {renderStars(m.stars, 'w-2.5 h-2.5')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddedMembers((prev) => prev.filter((x) => x.uid !== m.uid))}
                      className="p-1 text-rose-400 hover:text-rose-200 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                {totalDraftMembers < 5 && (
                  <p className="text-[11px] font-bold text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl p-2">
                    Add at least 5 members - Currently {totalDraftMembers}/5
                  </p>
                )}
              </div>

              {createError && (
                <div className="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-[11px] font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{createError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={creating || totalDraftMembers < 5 || currentUser.stars < 2}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {creating ? 'Creating Union...' : `Create Union (${totalDraftMembers} Members)`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ================= ADD MEMBER TO UNION MODAL (WORKS ON ACTIVE UNIONS TOO) ================= */}
      {addingToUnion && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#1a0f2e] border border-purple-700/60 rounded-3xl w-full max-w-sm p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-black text-white">
                  Add Member to {addingToUnion.name}
                </h3>
                <p className="text-[10px] text-purple-300">
                  Minimum 2 Stars required • Invite stays active once accepted
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddingToUnion(null)}
                className="p-1 rounded-full bg-purple-950 text-purple-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddReplacementSubmit} className="space-y-3">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={replaceUid}
                  onChange={(e) => setReplaceUid(e.target.value.toUpperCase())}
                  placeholder="Enter Member UID - e.g NAZ-818899"
                  className="flex-1 bg-[#251545] border border-purple-800/80 rounded-xl px-3 py-2 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  onClick={handleManualReplaceLookup}
                  disabled={replaceLookingUp || !replaceUid.trim()}
                  className="px-3 py-2 rounded-xl bg-purple-700 hover:bg-purple-600 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                >
                  {replaceLookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Find'}
                </button>
              </div>
              {replaceLookingUp && (
                <p className="text-[11px] text-purple-300 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching member...
                </p>
              )}
              {replaceLookup && (
                <div
                  className={`p-2.5 rounded-xl border text-xs ${
                    replaceLookup.found && replaceLookup.eligible
                      ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200'
                      : 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                  }`}
                >
                  {!replaceLookup.found ? (
                    <p>{replaceLookup.message}</p>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2.5">
                        {replaceLookup.photo ? (
                          <img
                            src={replaceLookup.photo}
                            alt={replaceLookup.name}
                            className="w-9 h-9 rounded-full object-cover border border-white/20 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-full bg-purple-800 flex items-center justify-center text-xs font-black text-white shrink-0">
                            {replaceLookup.name.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="font-black text-white block truncate">
                            {replaceLookup.name} ({replaceLookup.uid})
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {renderStars(replaceLookup.stars, 'w-2.5 h-2.5')}
                            <span className="text-[10px] font-black">{replaceLookup.level}</span>
                          </span>
                        </div>
                      </div>
                      <p className="text-[10px] text-purple-200">
                        Total Transactions: <strong>{replaceLookup.totalTransactions ?? replaceLookup.txCount ?? 0}</strong> •
                        Total Referrals: <strong>{replaceLookup.totalReferrals ?? 0}</strong>
                      </p>
                      {replaceLookup.stars < 2 ? (
                        <p className="font-bold text-rose-200">
                          User Not Eligible - {replaceLookup.stars}{' '}
                          {replaceLookup.stars === 1 ? 'Star' : 'Stars'} (Minimum is 2 Stars to join Union)
                        </p>
                      ) : (
                        <p className="font-bold text-emerald-300">
                          Eligible ({replaceLookup.stars} Stars) — Ready to send invite!
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
              <button
                type="submit"
                disabled={replaceSubmitting || !replaceLookup?.found || !replaceLookup?.eligible}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {replaceSubmitting ? 'Sending Invite...' : 'Send Invite'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
