import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  Star,
  RefreshCw,
  Loader2,
  X,
  AlertTriangle,
  Database,
} from 'lucide-react';
import { EasyBuyUnion } from '../../utils/easyBuyStorage';
import {
  adminReviewUnionOnServer,
  fetchEasyBuyUnionsAdminWithMeta,
  syncRecoverEasyBuyUnionsOnServer,
} from '../../lib/easyBuyApi';

interface EasyBuyUnionApprovalsPanelProps {
  onNotify?: (msg: string) => void;
  onPendingCountChange?: (count: number) => void;
}

const isWaitingMembersStatus = (status: EasyBuyUnion['status']) =>
  status === 'waiting_members' || status === 'forming';

export const EasyBuyUnionApprovalsPanel: React.FC<EasyBuyUnionApprovalsPanelProps> = ({
  onNotify,
  onPendingCountChange,
}) => {
  const [unions, setUnions] = useState<EasyBuyUnion[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState<
    'pending_admin' | 'active' | 'waiting_members' | 'rejected' | 'all'
  >('pending_admin');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<EasyBuyUnion | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadUnions = useCallback(
    async (clearStatus = false) => {
      setLoading(true);
      if (clearStatus) setStatusMsg(null);
      const res = await fetchEasyBuyUnionsAdminWithMeta();
      if (res.ok) {
        setUnions(res.items);
        onPendingCountChange?.(res.items.filter((u) => u.status === 'pending_admin').length);
      } else {
        setStatusMsg({
          ok: false,
          text: res.error || 'Could not load unions from PocketBase. Please refresh.',
        });
      }
      setLoading(false);
    },
    [onPendingCountChange]
  );

  useEffect(() => {
    loadUnions();
    const handler = () => loadUnions();
    window.addEventListener('naznet_easybuy_updated', handler);
    return () => window.removeEventListener('naznet_easybuy_updated', handler);
  }, [loadUnions]);

  const handleSyncRecover = async () => {
    setSyncing(true);
    setStatusMsg(null);
    const res = await syncRecoverEasyBuyUnionsOnServer();
    setSyncing(false);
    if (res.success) {
      const syncedItems = Array.isArray(res.items) ? res.items : [];
      setUnions(syncedItems);
      const pendingCount = syncedItems.filter((u) => u.status === 'pending_admin').length;
      onPendingCountChange?.(pendingCount);
      const msg =
        res.message ||
        `Synced ${syncedItems.length} union(s) from PocketBase (${pendingCount} pending admin approval).`;
      setStatusMsg({ ok: true, text: msg });
      onNotify?.(msg);
      if (pendingCount > 0) {
        setFilter('pending_admin');
      }
    } else {
      setStatusMsg({
        ok: false,
        text: res.message || 'Could not sync unions from PocketBase.',
      });
    }
  };

  const handleApprove = async (union: EasyBuyUnion) => {
    setBusyId(union.id);
    setStatusMsg(null);
    const res = await adminReviewUnionOnServer(union.id, 'approve');
    setBusyId(null);
    if (res.success) {
      setStatusMsg({ ok: true, text: res.message || `Union "${union.name}" is now ACTIVE!` });
      onNotify?.(res.message || `Approved Union ${union.name}`);
      loadUnions();
    } else {
      setStatusMsg({ ok: false, text: res.message || 'Could not approve union.' });
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !rejectReason.trim()) return;
    setBusyId(rejectTarget.id);
    setStatusMsg(null);
    const res = await adminReviewUnionOnServer(rejectTarget.id, 'reject', rejectReason.trim());
    setBusyId(null);
    if (res.success) {
      setStatusMsg({ ok: true, text: res.message || `Rejected Union "${rejectTarget.name}".` });
      onNotify?.(`Rejected Union ${rejectTarget.name}`);
      setRejectTarget(null);
      setRejectReason('');
      loadUnions();
    } else {
      setStatusMsg({ ok: false, text: res.message || 'Could not reject union.' });
    }
  };

  const matchesFilter = (u: EasyBuyUnion, tab: typeof filter) => {
    if (tab === 'all') return true;
    if (tab === 'waiting_members') return isWaitingMembersStatus(u.status);
    return u.status === tab;
  };

  const filtered = unions.filter((u) => matchesFilter(u, filter));

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-amber-400" />
            <span>EasyBuy Union Approvals</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Live PocketBase records (`easybuy_unions`). Review groups where all 5+ members have approved. Only ACTIVE groups allow members to apply for Group Buy.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          <button
            type="button"
            disabled={syncing || loading}
            onClick={handleSyncRecover}
            className="px-3 py-2 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 disabled:opacity-50 text-xs font-bold text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Database className="w-3.5 h-3.5" />
            )}
            <span>Sync / Recover Unions</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => loadUnions(true)}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            statusMsg.ok
              ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/60 border-rose-500/50 text-rose-200'
          }`}
        >
          {statusMsg.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'pending_admin', label: 'Pending Admin' },
            { id: 'active', label: 'Active' },
            { id: 'waiting_members', label: 'Waiting Members' },
            { id: 'rejected', label: 'Rejected' },
            { id: 'all', label: 'All' },
          ] as const
        ).map((tab) => {
          const count = unions.filter((u) => matchesFilter(u, tab.id)).length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black whitespace-nowrap cursor-pointer transition inline-flex items-center gap-1.5 ${
                filter === tab.id
                  ? 'bg-[#AF2EBF] text-white'
                  : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <span>
                {tab.label} ({count})
              </span>
              {tab.id === 'pending_admin' && count > 0 && (
                <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
              )}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="p-10 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading live unions from PocketBase...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 bg-slate-900/90 border border-slate-800 rounded-3xl text-center space-y-1.5">
          <Users className="w-9 h-9 text-slate-600 mx-auto" />
          <p className="text-xs font-bold text-slate-300">No unions in this category</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((u) => {
            const approvedCount = u.members.filter((m) => m.inviteStatus === 'approved').length;
            const readyForAdmin =
              u.members.length >= u.minMembers && approvedCount === u.members.length;

            return (
              <div
                key={u.id}
                className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-black text-white">{u.name}</h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          u.status === 'active'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : u.status === 'pending_admin'
                            ? 'bg-amber-500/20 text-amber-300'
                            : u.status === 'rejected'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-purple-500/20 text-purple-200'
                        }`}
                      >
                        {u.status === 'pending_admin'
                          ? 'All Approved - Pending Admin Approval'
                          : u.status === 'active'
                          ? 'ACTIVE'
                          : u.status === 'rejected'
                          ? 'REJECTED'
                          : 'Waiting Members'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Creator: <strong className="text-white">{u.creatorName}</strong> (
                      <span className="font-mono text-amber-300">{u.creatorUid}</span>) •{' '}
                      {approvedCount}/{u.members.length} members approved • Created{' '}
                      {new Date(u.createdAt).toLocaleDateString('en-NG')}
                    </p>
                  </div>

                  {u.status !== 'active' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === u.id || !readyForAdmin}
                        onClick={() => handleApprove(u)}
                        title={
                          readyForAdmin
                            ? 'Activate this Union'
                            : 'Waiting for all 5+ members to approve'
                        }
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {busyId === u.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4" />
                        )}
                        <span>Approve Union</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => {
                          setRejectTarget(u);
                          setRejectReason(u.rejectionReason || '');
                        }}
                        className="px-4 py-2 rounded-xl bg-rose-800 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject Union</span>
                      </button>
                    </div>
                  )}
                </div>

                {u.rejectionReason && (
                  <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-700/50 text-xs text-rose-200">
                    <strong>Rejection Reason:</strong> {u.rejectionReason}
                  </div>
                )}

                {/* Members Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {u.members.map((m) => (
                    <div
                      key={`${u.id}-${m.uid}`}
                      className="p-2.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {m.name} {m.isCreator ? '(Admin)' : ''}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] font-mono text-purple-300">{m.uid}</span>
                          <span className="inline-flex items-center gap-0.5">
                            {Array.from({ length: m.stars }).map((_, i) => (
                              <Star key={i} className="w-2.5 h-2.5 text-[#FFD700] fill-[#FFD700]" />
                            ))}
                          </span>
                          <span className="text-[10px] text-amber-300 font-bold">{m.stars}★</span>
                        </div>
                      </div>
                      {m.inviteStatus === 'approved' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-black text-emerald-300 shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>APPROVED</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] font-black text-amber-300 shrink-0">
                          <Clock className="w-3 h-3" />
                          <span>PENDING</span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-rose-700/60 rounded-3xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">
                Reject Union — {rejectTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="space-y-3">
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter reason for rejecting this Union..."
                className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyId) || !rejectReason.trim()}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
                >
                  Confirm Reject
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
