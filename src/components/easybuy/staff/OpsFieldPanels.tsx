import React, { useMemo, useState } from 'react';
import {
  PhoneCall,
  Bell,
  AlertTriangle,
  Banknote,
  ShieldAlert,
  MessageSquare,
  Send,
  CheckCircle2,
  ArrowUpRight,
  BookOpen,
  Trash2,
  Truck,
  Camera,
  UserPlus,
  Users,
  Award,
  Zap,
  Plus,
} from 'lucide-react';
import {
  EasyBuyWorkspaceResponse,
  ebLogCollectionContact,
  ebSubmitCashCollection,
  ebRecommendBlacklist,
  ebCreateTicket,
  ebUpdateTicket,
  ebAddFaq,
  ebDeleteFaq,
  ebUpdateDelivery,
  ebRegisterAgentCustomer,
} from '../../../lib/easyBuyStaffApi';
import { formatEasyBuyDueDateTime } from '../../../utils/easyBuyStorage';

interface StaffPanelProps {
  workspace: EasyBuyWorkspaceResponse;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// 7. COLLECTION / RECOVERY OFFICER (/easybuy-collection)
// ============================================================================
export const CollectionDashboardPanel: React.FC<StaffPanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const { orders, settings, collectionNotes, cashCollections, blacklistRequests } = workspace;
  const [tab, setTab] = useState<'overdue' | 'autodeduct' | 'cash_logs'>('overdue');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteInputs, setNoteInputs] = useState<Record<string, string>>({});
  const [cashModalOrder, setCashModalOrder] = useState<(typeof orders)[number] | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [cashType, setCashType] = useState<'weekly_payment' | 'first_deposit'>('weekly_payment');
  const [cashReceiptPhoto, setCashReceiptPhoto] = useState('');
  const [cashNotes, setCashNotes] = useState('');

  const graceMs = Math.max(0, Number(settings.overdueGraceHours ?? 2)) * 60 * 60 * 1000;

  const activeLoans = useMemo(
    () =>
      orders.filter((o) =>
        ['active', 'approved', 'overdue'].includes(String(o.status || '').toLowerCase())
      ),
    [orders]
  );

  const overdueLoans = useMemo(() => {
    const now = Date.now();
    return activeLoans
      .map((loan) => {
        const dueIso = loan.nextDueDate || loan.nextDue;
        const dueTs = dueIso ? new Date(dueIso).getTime() : NaN;
        const isOverdue =
          String(loan.status).toLowerCase() === 'overdue' ||
          (!Number.isNaN(dueTs) && now > dueTs + graceMs);
        const daysOverdue =
          !Number.isNaN(dueTs) && now > dueTs
            ? Math.max(1, Math.floor((now - dueTs) / (24 * 60 * 60 * 1000)))
            : isOverdue
            ? 1
            : 0;
        return { loan, isOverdue, daysOverdue };
      })
      .filter((x) => x.isOverdue)
      .sort((a, b) => b.daysOverdue - a.daysOverdue);
  }, [activeLoans, graceMs]);

  const handleLogContact = async (
    loan: (typeof orders)[number],
    actionType: 'reminder_sent' | 'called' | 'marked_contacted'
  ) => {
    const note =
      (noteInputs[loan.id] || '').trim() ||
      (actionType === 'reminder_sent'
        ? 'Overdue payment reminder sent.'
        : actionType === 'called'
        ? 'Called customer regarding overdue payment.'
        : 'Customer contacted.');
    setBusyId(`${actionType}_${loan.id}`);
    const res = await ebLogCollectionContact({
      orderId: loan.id,
      orderCode: loan.orderCode || loan.id,
      userName: loan.userName || loan.customerName || 'User',
      userPhone: loan.customerPhone || loan.phone || '',
      actionType,
      note,
    });
    setBusyId(null);
    onToast(res.message || 'Collection activity logged.', !res.success);
    if (res.success) {
      setNoteInputs((prev) => ({ ...prev, [loan.id]: '' }));
      await onRefresh();
    }
  };

  const handleRecommendBlacklist = async (loan: (typeof orders)[number], daysOverdue: number) => {
    setBusyId(`bl_${loan.id}`);
    const res = await ebRecommendBlacklist({
      userId: loan.userId || '',
      userName: loan.userName || loan.customerName || 'User',
      userUID: loan.userUID || loan.customerUid || '',
      userPhone: loan.customerPhone || loan.phone || '',
      orderCode: loan.orderCode || loan.id,
      daysOverdue,
      amountOwed: Number(loan.remainingBalance ?? loan.remainingAmount ?? loan.weeklyPayment ?? 0),
      reason:
        (noteInputs[loan.id] || '').trim() ||
        `Overdue by ${daysOverdue} day(s) — recommended for EasyBuy blacklist.`,
    });
    setBusyId(null);
    onToast(res.message || 'Blacklist recommendation submitted to Manager.', !res.success);
    if (res.success) await onRefresh();
  };

  const handleSubmitCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cashModalOrder) return;
    const amt = Math.round(Number(cashAmount) || 0);
    if (amt <= 0) {
      onToast('Enter a valid cash amount collected.', true);
      return;
    }
    setBusyId('submit_cash');
    const res = await ebSubmitCashCollection({
      orderId: cashModalOrder.id,
      amount: amt,
      paymentType: cashType,
      receiptPhoto: cashReceiptPhoto,
      notes: cashNotes,
    });
    setBusyId(null);
    onToast(res.message || 'Cash collection submitted to Finance.', !res.success);
    if (res.success) {
      setCashModalOrder(null);
      setCashAmount('');
      setCashReceiptPhoto('');
      setCashNotes('');
      await onRefresh();
    }
  };

  return (
    <div className="space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-rose-500/50">
          <span className="text-[11px] text-rose-300 font-bold">Overdue EasyBuy Orders Today</span>
          <p className="text-2xl font-black text-rose-400 mt-1">{overdueLoans.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[11px] text-slate-400 font-bold">Severe (&gt;14 Days)</span>
          <p className="text-2xl font-black text-amber-300 mt-1">
            {overdueLoans.filter((x) => x.daysOverdue >= 14).length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
          <span className="text-[11px] text-emerald-300 font-bold">Cash Receipts Submitted</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">{cashCollections.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-purple-500/40">
          <span className="text-[11px] text-purple-300 font-bold">Auto-Deduct Status</span>
          <p className="text-lg font-black text-white mt-1">
            {settings.autoDeductEnabled ? 'ACTIVE' : 'OFF (Manual)'}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {(
          [
            ['overdue', `Overdue List Today (${overdueLoans.length})`],
            ['autodeduct', `Auto-Deduct Status (${activeLoans.length})`],
            ['cash_logs', `Follow-Up & Cash Logs (${collectionNotes.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
              tab === k
                ? 'bg-rose-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'overdue' && (
        <div className="space-y-3">
          {overdueLoans.length === 0 ? (
            <div className="p-8 rounded-3xl bg-slate-900/80 border border-slate-800 text-center text-sm text-emerald-400 font-bold">
              No overdue EasyBuy payments right now. All active members are within their individual
              due schedules!
            </div>
          ) : (
            overdueLoans.map(({ loan, daysOverdue }) => {
              const dueLabel = formatEasyBuyDueDateTime(loan.nextDueDate || loan.nextDue);
              const owed = Number(loan.remainingBalance ?? loan.remainingAmount ?? 0);
              const phone = loan.customerPhone || loan.phone || '';
              return (
                <div
                  key={loan.id}
                  className="p-4 rounded-3xl bg-rose-950/25 border border-rose-500/50 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black text-rose-200">
                          {loan.userName || loan.customerName}
                        </span>
                        <span className="text-[11px] font-mono text-purple-300">
                          {loan.userUID || loan.customerUid}
                        </span>
                        <span className="text-[10px] font-black bg-rose-600 text-white px-2 py-0.5 rounded-full">
                          {daysOverdue} DAY(S) OVERDUE
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 mt-1">
                        {loan.productName} • Weekly Due:{' '}
                        <strong className="text-white font-mono">
                          ₦{Number(loan.weeklyPayment || 0).toLocaleString('en-NG')}
                        </strong>{' '}
                        • Remaining:{' '}
                        <strong className="text-rose-300 font-mono">
                          ₦{owed.toLocaleString('en-NG')}
                        </strong>
                      </p>
                      <p className="text-[11px] text-rose-300 mt-0.5">
                        Individual Due Time: <strong>{dueLabel}</strong> • Phone:{' '}
                        <strong className="text-white">{phone || 'N/A'}</strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {phone && (
                        <a
                          href={`tel:${phone}`}
                          onClick={() => handleLogContact(loan, 'called')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1"
                        >
                          <PhoneCall className="w-3.5 h-3.5" /> Call User
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={busyId === `reminder_sent_${loan.id}`}
                        onClick={() => handleLogContact(loan, 'reminder_sent')}
                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Bell className="w-3.5 h-3.5" /> Send Reminder
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashModalOrder(loan);
                          setCashAmount(String(loan.weeklyPayment || ''));
                        }}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Banknote className="w-3.5 h-3.5" /> Collect Cash
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `bl_${loan.id}`}
                        onClick={() => handleRecommendBlacklist(loan, daysOverdue)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1 cursor-pointer ${
                          daysOverdue >= 14
                            ? 'bg-rose-600 hover:bg-rose-500 text-white'
                            : 'bg-slate-900 hover:bg-rose-900 text-rose-300 border border-rose-500/40'
                        }`}
                      >
                        <ShieldAlert className="w-3.5 h-3.5" /> Recommend Blacklist
                      </button>
                    </div>
                  </div>

                  {/* Follow-up Note Row */}
                  <div className="flex items-center gap-2 pt-2 border-t border-rose-900/50">
                    <input
                      type="text"
                      placeholder='Add follow-up note (e.g. "User promised to pay tomorrow")...'
                      value={noteInputs[loan.id] || ''}
                      onChange={(e) =>
                        setNoteInputs((prev) => ({ ...prev, [loan.id]: e.target.value }))
                      }
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={busyId === `marked_contacted_${loan.id}`}
                      onClick={() => handleLogContact(loan, 'marked_contacted')}
                      className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black cursor-pointer shrink-0"
                    >
                      Mark Contacted
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'autodeduct' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <span>Auto-Deduct Status on Active EasyBuy Orders</span>
            </h3>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-black ${
                settings.autoDeductEnabled
                  ? 'bg-emerald-600/30 text-emerald-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              Global Auto-Deduct: {settings.autoDeductEnabled ? 'ON' : 'OFF'}
            </span>
          </div>
          <div className="space-y-2">
            {activeLoans.map((l) => (
              <div
                key={l.id}
                className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 text-xs flex-wrap"
              >
                <div>
                  <span className="font-black text-white">{l.userName || l.customerName}</span>{' '}
                  <span className="text-slate-400">({l.productName})</span>
                  <p className="text-[11px] text-slate-400">
                    Next Due: {formatEasyBuyDueDateTime(l.nextDueDate || l.nextDue)} •
                    Weekly: ₦{Number(l.weeklyPayment ?? l.weeklyAmount ?? 0).toLocaleString('en-NG')}
                  </p>
                </div>
                <span className="text-[11px] font-bold text-amber-300">
                  {settings.autoDeductEnabled ? 'Auto-Deduct Scheduled' : 'Manual Payment Mode'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'cash_logs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-2.5">
            <h3 className="text-sm font-black text-white">Recent Contact Notes</h3>
            {collectionNotes.length === 0 ? (
              <p className="text-xs text-slate-400">No contact logs yet.</p>
            ) : (
              collectionNotes.slice(0, 20).map((n) => (
                <div key={n.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                  <div className="flex justify-between">
                    <span className="font-black text-white">{n.userName}</span>
                    <span className="text-[10px] text-purple-300 uppercase font-bold">
                      {n.actionType.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-slate-300 mt-1">{n.note}</p>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {n.officerName} • {new Date(n.createdAt).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-2.5">
            <h3 className="text-sm font-black text-white">
              Cash Collections &amp; Blacklist Recommendations
            </h3>
            {cashCollections.map((c) => (
              <div key={c.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <div className="flex justify-between">
                  <span className="font-black text-white">
                    {c.userName} — ₦{c.amount.toLocaleString('en-NG')}
                  </span>
                  <span
                    className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                      c.status === 'confirmed'
                        ? 'bg-emerald-600/30 text-emerald-300'
                        : c.status === 'rejected'
                        ? 'bg-rose-600/30 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {c.status === 'pending_finance' ? 'Pending Finance' : c.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Collected By:{' '}
                  <span className="font-mono font-bold text-emerald-300">
                    {c.collectedByPersonalCode
                      ? `${c.collectedByPersonalCode} (${c.collectedByName})`
                      : c.collectedByName}
                  </span>{' '}
                  • {c.orderCode}
                </p>
              </div>
            ))}
            {blacklistRequests.map((b) => (
              <div key={b.id} className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/40 text-xs">
                <div className="flex justify-between">
                  <span className="font-black text-rose-200">
                    Blacklist: {b.userName} ({b.daysOverdue}d overdue)
                  </span>
                  <span className="text-[10px] font-black uppercase text-amber-300">{b.status}</span>
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5">{b.reason}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cash Collection Modal */}
      {cashModalOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitCash}
            className="w-full max-w-md bg-slate-950 border border-slate-700 rounded-3xl p-5 space-y-3"
          >
            <h3 className="text-sm font-black text-white">
              Collect Cash — {cashModalOrder.userName || cashModalOrder.customerName}
            </h3>
            <p className="text-xs text-slate-400">
              Submitted cash goes to EasyBuy Finance Officer for confirmation before updating the
              goods balance.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Amount (₦)
                </label>
                <input
                  type="number"
                  required
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">Type</label>
                <select
                  value={cashType}
                  onChange={(e) => setCashType(e.target.value as any)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="weekly_payment">Weekly Payment</option>
                  <option value="first_deposit">First Deposit</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Upload Receipt Photo
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const url = await readFileAsDataUrl(file);
                    setCashReceiptPhoto(url);
                  }
                }}
                className="w-full text-xs text-slate-300"
              />
              {cashReceiptPhoto && (
                <img
                  src={cashReceiptPhoto}
                  alt="Receipt preview"
                  className="mt-2 h-24 w-full object-cover rounded-xl border border-slate-700"
                />
              )}
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Notes</label>
              <input
                type="text"
                value={cashNotes}
                onChange={(e) => setCashNotes(e.target.value)}
                placeholder="Receipt reference or payer note..."
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCashModalOrder(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'submit_cash'}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
              >
                Submit to Finance
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 8. CUSTOMER SUPPORT (/easybuy-support)
// ============================================================================
export const SupportDashboardPanel: React.FC<StaffPanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const { tickets, faqs } = workspace;
  const [tab, setTab] = useState<'tickets' | 'faqs'>('tickets');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(tickets[0]?.id || null);
  const [replyText, setReplyText] = useState('');
  const [busy, setBusy] = useState(false);

  // Create Ticket form
  const [showNewTicket, setShowNewTicket] = useState(false);
  const [tName, setTName] = useState('');
  const [tUid, setTUid] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tSubject, setTSubject] = useState('');
  const [tCategory, setTCategory] = useState('EasyBuy Application');
  const [tMsg, setTMsg] = useState('');

  // FAQ form
  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');
  const [faqLang, setFaqLang] = useState<'English' | 'Hausa'>('English');
  const [faqFilter, setFaqFilter] = useState<'All' | 'English' | 'Hausa'>('All');

  const activeTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) || tickets[0] || null,
    [tickets, selectedTicketId]
  );

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await ebCreateTicket({
      userName: tName,
      userUID: tUid,
      userPhone: tPhone,
      subject: tSubject,
      category: tCategory,
      message: tMsg,
    });
    setBusy(false);
    onToast(res.message || 'EasyBuy ticket created.', !res.success);
    if (res.success) {
      setShowNewTicket(false);
      setTName('');
      setTUid('');
      setTPhone('');
      setTSubject('');
      setTMsg('');
      await onRefresh();
    }
  };

  const handleTicketAction = async (
    ticketId: string,
    payload: { reply?: string; status?: 'open' | 'escalated_loans' | 'escalated_finance' | 'resolved' }
  ) => {
    setBusy(true);
    const res = await ebUpdateTicket(ticketId, payload);
    setBusy(false);
    onToast(res.message || 'Ticket updated.', !res.success);
    if (res.success) {
      if (payload.reply) setReplyText('');
      await onRefresh();
    }
  };

  const handleAddFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqQ.trim() || !faqA.trim()) return;
    setBusy(true);
    const res = await ebAddFaq({ question: faqQ, answer: faqA, language: faqLang });
    setBusy(false);
    onToast(res.message || 'FAQ added.', !res.success);
    if (res.success) {
      setFaqQ('');
      setFaqA('');
      await onRefresh();
    }
  };

  const filteredFaqs = useMemo(
    () => (faqFilter === 'All' ? faqs : faqs.filter((f) => f.language === faqFilter)),
    [faqs, faqFilter]
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('tickets')}
            className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
              tab === 'tickets'
                ? 'bg-purple-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            EasyBuy Tickets ({tickets.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('faqs')}
            className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
              tab === 'faqs'
                ? 'bg-purple-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            EasyBuy FAQ — Hausa &amp; English ({faqs.length})
          </button>
        </div>

        {tab === 'tickets' && (
          <button
            type="button"
            onClick={() => setShowNewTicket((v) => !v)}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Log New EasyBuy Ticket
          </button>
        )}
      </div>

      {tab === 'tickets' && (
        <div className="space-y-4">
          {showNewTicket && (
            <form
              onSubmit={handleCreateTicket}
              className="p-4 rounded-3xl bg-slate-900 border border-purple-500/40 grid grid-cols-1 sm:grid-cols-3 gap-3"
            >
              <input
                required
                placeholder="Customer Name"
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="Customer UID (e.g. NAZ-123456)"
                value={tUid}
                onChange={(e) => setTUid(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
              <input
                placeholder="Phone"
                value={tPhone}
                onChange={(e) => setTPhone(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
              <input
                required
                placeholder="Subject"
                value={tSubject}
                onChange={(e) => setTSubject(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white sm:col-span-2"
              />
              <select
                value={tCategory}
                onChange={(e) => setTCategory(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option>EasyBuy Application</option>
                <option>First Deposit / Refund</option>
                <option>Group Buy</option>
                <option>Weekly Payment</option>
                <option>Delivery</option>
              </select>
              <textarea
                required
                rows={2}
                placeholder="Customer inquiry details..."
                value={tMsg}
                onChange={(e) => setTMsg(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white sm:col-span-3"
              />
              <div className="sm:col-span-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewTicket(false)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded-xl bg-purple-600 text-white text-xs font-black cursor-pointer"
                >
                  Create Ticket
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Ticket List */}
            <div className="space-y-2">
              {tickets.length === 0 ? (
                <p className="text-xs text-slate-400 p-4 rounded-2xl bg-slate-900 border border-slate-800">
                  No EasyBuy tickets yet.
                </p>
              ) : (
                tickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTicketId(t.id)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                      activeTicket?.id === t.id
                        ? 'bg-purple-950/50 border-purple-500'
                        : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-white truncate">{t.subject}</span>
                      <span
                        className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${
                          t.status === 'resolved'
                            ? 'bg-emerald-600/30 text-emerald-300'
                            : t.status.startsWith('escalated')
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-indigo-600/30 text-indigo-300'
                        }`}
                      >
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {t.userName} ({t.userUID || 'Guest'}) • {t.category}
                    </p>
                  </button>
                ))
              )}
            </div>

            {/* Active Ticket Conversation */}
            <div className="lg:col-span-2 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 flex flex-col justify-between min-h-[360px]">
              {activeTicket ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2 flex-wrap border-b border-slate-800 pb-3">
                      <div>
                        <h4 className="text-sm font-black text-white flex items-center gap-2">
                          <MessageSquare className="w-4 h-4 text-purple-400" />
                          <span>{activeTicket.subject}</span>
                        </h4>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {activeTicket.userName} ({activeTicket.userUID}) • {activeTicket.userPhone}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleTicketAction(activeTicket.id, { status: 'escalated_loans' })
                          }
                          className="px-2.5 py-1 rounded-lg bg-amber-600/25 hover:bg-amber-600 text-amber-200 hover:text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowUpRight className="w-3 h-3" /> Escalate Approvals
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleTicketAction(activeTicket.id, { status: 'escalated_finance' })
                          }
                          className="px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600 text-indigo-200 hover:text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowUpRight className="w-3 h-3" /> Escalate Finance
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleTicketAction(activeTicket.id, { status: 'resolved' })
                          }
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Resolve
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2 max-h-60 overflow-y-auto scrollbar-none">
                      {activeTicket.messages.map((m, i) => (
                        <div
                          key={m.id || i}
                          className={`p-3 rounded-2xl text-xs ${
                            m.senderType === 'staff'
                              ? 'bg-purple-950/60 border border-purple-500/40 ml-8 text-purple-100'
                              : 'bg-slate-950 border border-slate-800 mr-8 text-slate-200'
                          }`}
                        >
                          <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                            <span className="font-bold text-white">{m.senderName}</span>
                            <span>{new Date(m.createdAt).toLocaleTimeString()}</span>
                          </div>
                          <p>{m.message}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyText.trim()) return;
                      handleTicketAction(activeTicket.id, { reply: replyText.trim() });
                    }}
                    className="flex items-center gap-2 pt-3 border-t border-slate-800 mt-3"
                  >
                    <input
                      type="text"
                      placeholder="Write a helpful EasyBuy reply..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy || !replyText.trim()}
                      className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" /> Reply
                    </button>
                  </form>
                </>
              ) : (
                <p className="text-xs text-slate-400 m-auto">Select a ticket to respond.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'faqs' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleAddFaq}
            className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3"
          >
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-purple-400" /> Add EasyBuy FAQ
            </h3>
            <select
              value={faqLang}
              onChange={(e) => setFaqLang(e.target.value as 'English' | 'Hausa')}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="English">English</option>
              <option value="Hausa">Hausa</option>
            </select>
            <input
              required
              placeholder="Question..."
              value={faqQ}
              onChange={(e) => setFaqQ(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            />
            <textarea
              required
              rows={4}
              placeholder="Clear answer..."
              value={faqA}
              onChange={(e) => setFaqA(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black cursor-pointer"
            >
              Save FAQ
            </button>
          </form>

          <div className="lg:col-span-2 p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-white">EasyBuy Knowledge Base</h3>
              <div className="flex gap-1.5">
                {(['All', 'English', 'Hausa'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setFaqFilter(lang)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                      faqFilter === lang
                        ? 'bg-purple-600 text-white'
                        : 'bg-slate-950 text-slate-400'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2.5">
              {filteredFaqs.map((f) => (
                <div
                  key={f.id}
                  className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-3"
                >
                  <div>
                    <span className="text-[10px] font-black uppercase bg-indigo-900/60 text-indigo-200 px-2 py-0.5 rounded">
                      {f.language}
                    </span>
                    <p className="text-xs font-black text-white mt-1.5">{f.question}</p>
                    <p className="text-xs text-slate-300 mt-1">{f.answer}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await ebDeleteFaq(f.id);
                      onToast(res.message || 'FAQ deleted.', !res.success);
                      if (res.success) await onRefresh();
                    }}
                    className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-700 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 9. DELIVERY OFFICER (/easybuy-delivery)
// ============================================================================
export const DeliveryDashboardPanel: React.FC<StaffPanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const { deliveries, me } = workspace;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [riderInputs, setRiderInputs] = useState<Record<string, { name: string; phone: string }>>(
    {}
  );
  const [proofPhotos, setProofPhotos] = useState<Record<string, string>>({});

  const deliveredCount = deliveries.filter((d) => d.status === 'delivered').length;
  const totalBonus = deliveredCount * 500;

  const handleUpdate = async (
    id: string,
    payload: {
      status?: 'picked' | 'delivered';
      riderName?: string;
      riderPhone?: string;
      proofPhoto?: string;
    }
  ) => {
    setBusyId(id);
    const res = await ebUpdateDelivery(id, payload);
    setBusyId(null);
    onToast(res.message || 'Delivery updated.', !res.success);
    if (res.success) await onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
          <span className="text-[11px] text-amber-300 font-bold">Pending Pickup</span>
          <p className="text-2xl font-black text-amber-300 mt-1">
            {deliveries.filter((d) => d.status === 'pending_pickup').length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-indigo-500/40">
          <span className="text-[11px] text-indigo-300 font-bold">Out for Delivery</span>
          <p className="text-2xl font-black text-indigo-300 mt-1">
            {deliveries.filter((d) => d.status === 'picked').length}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
          <span className="text-[11px] text-emerald-300 font-bold">Delivered</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">{deliveredCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-purple-500/40">
          <span className="text-[11px] text-purple-300 font-bold">Delivery Bonus (₦500/ea)</span>
          <p className="text-2xl font-black text-white mt-1 font-mono">
            ₦{totalBonus.toLocaleString('en-NG')}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Base Salary: ₦{Number(me.salary || 70000).toLocaleString('en-NG')}
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {deliveries.length === 0 ? (
          <div className="p-8 rounded-3xl bg-slate-900/80 border border-slate-800 text-center text-sm text-slate-400">
            No approved EasyBuy orders awaiting delivery yet. Deliveries are auto-created when EasyBuy orders
            are approved.
          </div>
        ) : (
          deliveries.map((d) => {
            const rInput = riderInputs[d.id] || {
              name: d.riderName || '',
              phone: d.riderPhone || '',
            };
            const proof = proofPhotos[d.id] || d.proofPhoto || '';
            return (
              <div
                key={d.id}
                className={`p-5 rounded-3xl border space-y-3 ${
                  d.status === 'delivered'
                    ? 'bg-emerald-950/20 border-emerald-500/40'
                    : 'bg-slate-900/90 border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Truck className="w-4 h-4 text-purple-400" />
                      <h4 className="text-sm font-black text-white">{d.itemsSummary}</h4>
                      <span className="text-[10px] font-mono text-slate-400">{d.orderCode}</span>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          d.status === 'delivered'
                            ? 'bg-emerald-600 text-white'
                            : d.status === 'picked'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-amber-500 text-black'
                        }`}
                      >
                        {d.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1">
                      Customer: <strong className="text-white">{d.userName}</strong> • Phone:{' '}
                      <strong>{d.userPhone}</strong>
                    </p>
                    <p className="text-[11px] text-slate-400">Address: {d.address}</p>
                    {d.status === 'delivered' && (d.deliveredByCode || d.updatedBy) && (
                      <p className="text-[11px] font-mono font-bold text-emerald-300 mt-0.5">
                        Delivered By:{' '}
                        {d.deliveredByCode
                          ? `${d.deliveredByCode} (${d.deliveredByName || ''})`
                          : d.updatedBy}
                      </p>
                    )}
                  </div>

                  {d.status !== 'delivered' && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {d.status === 'pending_pickup' && (
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handleUpdate(d.id, { status: 'picked' })}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black cursor-pointer"
                        >
                          Mark Picked
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() =>
                          handleUpdate(d.id, { status: 'delivered', proofPhoto: proof })
                        }
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Mark Delivered (+₦500)
                      </button>
                    </div>
                  )}
                </div>

                {/* Assign Rider & Proof Photo */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center gap-2 md:col-span-2 flex-wrap">
                    <input
                      type="text"
                      placeholder="Rider Name"
                      value={rInput.name}
                      onChange={(e) =>
                        setRiderInputs((prev) => ({
                          ...prev,
                          [d.id]: { ...rInput, name: e.target.value },
                        }))
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white flex-1 min-w-[120px]"
                    />
                    <input
                      type="text"
                      placeholder="Rider Phone"
                      value={rInput.phone}
                      onChange={(e) =>
                        setRiderInputs((prev) => ({
                          ...prev,
                          [d.id]: { ...rInput, phone: e.target.value },
                        }))
                      }
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white flex-1 min-w-[120px]"
                    />
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() =>
                        handleUpdate(d.id, { riderName: rInput.name, riderPhone: rInput.phone })
                      }
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Assign Rider
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer">
                      <Camera className="w-3.5 h-3.5 text-purple-400" />
                      <span>{proof ? 'Change Proof Photo' : 'Upload Proof Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const url = await readFileAsDataUrl(file);
                            setProofPhotos((prev) => ({ ...prev, [d.id]: url }));
                          }
                        }}
                      />
                    </label>
                    {proof && (
                      <img
                        src={proof}
                        alt="Delivery proof"
                        className="w-9 h-9 rounded-lg object-cover border border-emerald-500"
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 11. FIELD AGENT (/easybuy-agent)
// ============================================================================
export const AgentDashboardPanel: React.FC<StaffPanelProps> = ({
  workspace,
  onRefresh,
  onToast,
}) => {
  const { agentCustomers, orders, cashCollections, me } = workspace;
  const [tab, setTab] = useState<'register' | 'users' | 'cash'>('register');
  const [busy, setBusy] = useState(false);

  // Register user form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [nin, setNin] = useState('');
  const [address, setAddress] = useState('');

  // Cash collection form
  const [selectedOrderId, setSelectedOrderId] = useState(orders[0]?.id || '');
  const [cashAmount, setCashAmount] = useState('');
  const [cashType, setCashType] = useState<'first_deposit' | 'weekly_payment'>('first_deposit');
  const [receiptPhoto, setReceiptPhoto] = useState('');
  const [cashNotes, setCashNotes] = useState('');

  const myCustomers = useMemo(
    () => agentCustomers.filter((c) => c.registeredByStaffId === me.id || me.role === 'easybuy_ceo'),
    [agentCustomers, me.id, me.role]
  );

  const completedLoansCount = myCustomers.reduce(
    (sum, c) => sum + Number(c.completedLoanCount || 0),
    0
  );
  const myCommission = completedLoansCount * 500;

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await ebRegisterAgentCustomer({ fullName, phone, nin, address });
    setBusy(false);
    onToast(res.message || 'EasyBuy user registered.', !res.success);
    if (res.success) {
      setFullName('');
      setPhone('');
      setNin('');
      setAddress('');
      await onRefresh();
    }
  };

  const handleCollectCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderId) {
      onToast('Select an EasyBuy order first.', true);
      return;
    }
    setBusy(true);
    const res = await ebSubmitCashCollection({
      orderId: selectedOrderId,
      amount: Math.round(Number(cashAmount) || 0),
      paymentType: cashType,
      receiptPhoto,
      notes: cashNotes,
    });
    setBusy(false);
    onToast(res.message || 'Cash submitted to Finance Officer for confirmation.', !res.success);
    if (res.success) {
      setCashAmount('');
      setReceiptPhoto('');
      setCashNotes('');
      await onRefresh();
    }
  };

  return (
    <div className="space-y-5">
      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800">
          <span className="text-[11px] text-slate-400 font-bold">My Registered Users</span>
          <p className="text-2xl font-black text-white mt-1">{myCustomers.length}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-emerald-500/40">
          <span className="text-[11px] text-emerald-300 font-bold">Completed EasyBuy Orders</span>
          <p className="text-2xl font-black text-emerald-400 mt-1">{completedLoansCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/40">
          <span className="text-[11px] text-amber-300 font-bold">Commission (₦500/order)</span>
          <p className="text-2xl font-black text-amber-300 mt-1 font-mono">
            ₦{myCommission.toLocaleString('en-NG')}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-purple-500/40">
          <span className="text-[11px] text-purple-300 font-bold">Base Salary</span>
          <p className="text-2xl font-black text-white mt-1 font-mono">
            ₦{Number(me.salary || 60000).toLocaleString('en-NG')}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {(
          [
            ['register', 'Register EasyBuy User (KYC)'],
            ['users', `My EasyBuy Users (${myCustomers.length})`],
            ['cash', 'Cash Collection → Finance'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${
              tab === k
                ? 'bg-purple-600 text-white'
                : 'bg-slate-900 text-slate-300 border border-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'register' && (
        <form
          onSubmit={handleRegister}
          className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3 max-w-xl"
        >
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-purple-400" />
            <span>Register New EasyBuy User &amp; KYC</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            Field Agents can onboard EasyBuy buyers and collect verified cash payments. EasyBuy
            approval is handled strictly by Approval Officers.
          </p>
          <input
            required
            placeholder="Full Legal Name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Phone Number (080...)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
            <input
              required
              placeholder="NIN (11 digits)"
              value={nin}
              onChange={(e) => setNin(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
            />
          </div>
          <input
            required
            placeholder="Home / Shop Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
          >
            {busy ? 'Registering...' : 'Register Customer for EasyBuy'}
          </button>
        </form>
      )}

      {tab === 'users' && (
        <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-purple-400" />
            <span>My Registered EasyBuy Users (View Only)</span>
          </h3>
          {myCustomers.length === 0 ? (
            <p className="text-xs text-slate-400">No EasyBuy users registered by you yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {myCustomers.map((c) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-white">{c.fullName}</span>
                    <span className="text-[10px] font-black text-amber-300">{c.stars}★</span>
                  </div>
                  <p className="text-slate-400">
                    {c.phone} • NIN: <span className="font-mono">{c.nin}</span>
                  </p>
                  <p className="text-[11px] text-slate-400">{c.address}</p>
                  <div className="flex items-center justify-between pt-1 text-[10px]">
                    <span className="text-emerald-400 font-bold uppercase">
                      KYC: {c.kycStatus}
                    </span>
                    <span className="text-purple-300 font-bold inline-flex items-center gap-1">
                      <Award className="w-3 h-3" /> {c.completedLoanCount} Completed (₦
                      {(c.completedLoanCount * 500).toLocaleString('en-NG')} Comm)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'cash' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={handleCollectCash}
            className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-3"
          >
            <h3 className="text-sm font-black text-white">Submit Cash Payment to Finance</h3>
            <select
              value={selectedOrderId}
              onChange={(e) => setSelectedOrderId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="">-- Select EasyBuy Order --</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.userName || o.customerName} — {o.productName} ({o.orderCode || o.id})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                required
                placeholder="Amount (₦)"
                value={cashAmount}
                onChange={(e) => setCashAmount(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
              />
              <select
                value={cashType}
                onChange={(e) => setCashType(e.target.value as any)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              >
                <option value="first_deposit">First Deposit</option>
                <option value="weekly_payment">Weekly Payment</option>
              </select>
            </div>
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setReceiptPhoto(await readFileAsDataUrl(file));
              }}
              className="w-full text-xs text-slate-300"
            />
            <input
              type="text"
              placeholder="Receipt / Payer Note"
              value={cashNotes}
              onChange={(e) => setCashNotes(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
            >
              Send Cash Receipt to Finance
            </button>
          </form>

          <div className="p-5 rounded-3xl bg-slate-900/90 border border-slate-800 space-y-2.5">
            <h3 className="text-sm font-black text-white">My Submitted Cash Collections</h3>
            {cashCollections.filter((c) => c.collectedByStaffId === me.id).length === 0 ? (
              <p className="text-xs text-slate-400">No cash receipts submitted yet.</p>
            ) : (
              cashCollections
                .filter((c) => c.collectedByStaffId === me.id)
                .map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs flex justify-between items-center"
                  >
                    <div>
                      <p className="font-black text-white">
                        {c.userName} — ₦{c.amount.toLocaleString('en-NG')}
                      </p>
                      <p className="text-[10px] text-slate-400">{c.orderCode}</p>
                    </div>
                    <span className="text-[10px] font-black uppercase text-amber-300">
                      {c.status === 'pending_finance' ? 'Pending Finance' : c.status}
                    </span>
                  </div>
                ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
