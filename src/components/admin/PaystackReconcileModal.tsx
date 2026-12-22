import React, { useEffect, useState } from 'react';
import {
  X,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Terminal,
  Wallet,
  Loader2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  adminFetchWebhookLogs,
  adminManualCreditWallet,
  adminReconcilePaystack,
  PaystackWebhookLogEntry,
} from '../../lib/virtualAccounts';

export type PaystackModalTab = 'reconcile' | 'webhooks' | 'manual';

interface PaystackReconcileModalProps {
  isOpen: boolean;
  initialTab?: PaystackModalTab;
  onClose: () => void;
  onWalletUpdated?: () => void;
  showToast?: (msg: string) => void;
}

const BINTA_MISSING_DEPOSIT = {
  accountNumber: '9790272691',
  accountName: 'NAZNET/BELLO BINTA',
  amount: '210',
  reference: 'TRF|2MPT1fy8s|2134788328739065856',
  sessionId: '090405261221000936158339406927',
  reason: 'Dec 20 12:09 AM Moniepoint transfer to Wema DVA 9790272691',
};

export const PaystackReconcileModal: React.FC<PaystackReconcileModalProps> = ({
  isOpen,
  initialTab = 'reconcile',
  onClose,
  onWalletUpdated,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<PaystackModalTab>(initialTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Reconcile state
  const [recRef, setRecRef] = useState('');
  const [recSession, setRecSession] = useState('');
  const [recAccount, setRecAccount] = useState('');
  const [scanRecentDva, setScanRecentDva] = useState(true);
  const [isReconciling, setIsReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState<{
    success: boolean;
    message: string;
    details?: Array<{
      reference: string;
      sessionId?: string;
      amount?: number;
      accountNumber?: string;
      outcome: string;
      message: string;
    }>;
  } | null>(null);

  // Webhook logs state
  const [webhookLogs, setWebhookLogs] = useState<PaystackWebhookLogEntry[]>([]);
  const [webhookUrls, setWebhookUrls] = useState<string[]>([]);
  const [secretStatus, setSecretStatus] = useState<{
    secret: boolean;
    webhookSecret: boolean;
    pbReady: boolean;
  }>({ secret: false, webhookSecret: false, pbReady: false });
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  // Manual credit state
  const [mcUserId, setMcUserId] = useState('');
  const [mcAccountNumber, setMcAccountNumber] = useState('');
  const [mcAccountName, setMcAccountName] = useState('');
  const [mcAmount, setMcAmount] = useState('');
  const [mcReference, setMcReference] = useState('');
  const [mcSessionId, setMcSessionId] = useState('');
  const [mcReason, setMcReason] = useState('');
  const [isCrediting, setIsCrediting] = useState(false);
  const [manualResult, setManualResult] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (initialTab === 'webhooks') {
        loadWebhookLogs();
      }
    }
  }, [isOpen, initialTab]);

  const loadWebhookLogs = async () => {
    setIsLoadingLogs(true);
    setLogsError('');
    const res = await adminFetchWebhookLogs();
    setIsLoadingLogs(false);
    if (!res.success) {
      setLogsError(res.message || 'Could not fetch webhook logs.');
      return;
    }
    setWebhookLogs(res.logs);
    setWebhookUrls(res.webhookUrls);
    setSecretStatus({
      secret: res.paystackSecretConfigured,
      webhookSecret: res.paystackWebhookSecretConfigured,
      pbReady: res.pbCollectionAvailable,
    });
  };

  const copyText = (val: string, key: string) => {
    try {
      navigator.clipboard?.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore
    }
  };

  const handleRunReconcile = async () => {
    setIsReconciling(true);
    setReconcileResult(null);
    const res = await adminReconcilePaystack({
      reference: recRef.trim() || undefined,
      sessionId: recSession.trim() || undefined,
      accountNumber: recAccount.trim() || undefined,
      scanRecentDva,
    });
    setIsReconciling(false);
    setReconcileResult({
      success: res.success,
      message: res.message,
      details: res.details,
    });
    if (res.success && (res.creditedCount || 0) > 0) {
      showToast?.(res.message);
      onWalletUpdated?.();
    }
  };

  const handleRunManualCredit = async () => {
    const parsedAmt = Number(mcAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setManualResult({ success: false, message: 'Enter a valid positive amount in Naira.' });
      return;
    }
    setIsCrediting(true);
    setManualResult(null);
    const res = await adminManualCreditWallet({
      userId: mcUserId.trim() || undefined,
      accountNumber: mcAccountNumber.trim() || undefined,
      accountName: mcAccountName.trim() || undefined,
      amount: parsedAmt,
      reference: mcReference.trim() || undefined,
      sessionId: mcSessionId.trim() || undefined,
      reason: mcReason.trim() || undefined,
    });
    setIsCrediting(false);
    setManualResult({ success: res.success, message: res.message });
    if (res.success) {
      showToast?.(res.message);
      onWalletUpdated?.();
    }
  };

  const prefillBintaReconcile = () => {
    setRecRef(BINTA_MISSING_DEPOSIT.reference);
    setRecSession(BINTA_MISSING_DEPOSIT.sessionId);
    setRecAccount(BINTA_MISSING_DEPOSIT.accountNumber);
  };

  const prefillBintaManual = () => {
    setMcAccountNumber(BINTA_MISSING_DEPOSIT.accountNumber);
    setMcAccountName(BINTA_MISSING_DEPOSIT.accountName);
    setMcAmount(BINTA_MISSING_DEPOSIT.amount);
    setMcReference(BINTA_MISSING_DEPOSIT.reference);
    setMcSessionId(BINTA_MISSING_DEPOSIT.sessionId);
    setMcReason(BINTA_MISSING_DEPOSIT.reason);
  };

  if (!isOpen) return null;

  const outcomeBadgeClass = (outcome: string) => {
    if (outcome === 'credited') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    if (outcome === 'duplicate' || outcome === 'already_credited') {
      return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
    }
    if (outcome === 'invalid_signature' || outcome === 'missing_signature' || outcome === 'error') {
      return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
    }
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-black text-white">Paystack Funding Recovery &amp; Webhook Logs</h2>
            <p className="text-[11px] text-slate-400">
              Reconcile missed virtual account transfers, inspect incoming webhooks, or issue a logged manual credit.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 px-5 pt-3 pb-2 border-b border-slate-800 bg-slate-950/40">
          {(
            [
              { id: 'reconcile', label: 'Reconcile with Paystack', icon: RefreshCw },
              { id: 'webhooks', label: 'Webhook Logs', icon: Terminal },
              { id: 'manual', label: 'Manual Credit', icon: Wallet },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  if (t.id === 'webhooks') loadWebhookLogs();
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === t.id
                    ? 'bg-[#AF2EBF] text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {activeTab === 'reconcile' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-cyan-950/40 border border-cyan-800/60 rounded-2xl">
                <div className="text-[11px] text-cyan-100">
                  <span className="font-bold">Reported missing transfer:</span> ₦210 • Wema 9790272691 (NAZNET/BELLO BINTA)
                </div>
                <button
                  type="button"
                  onClick={prefillBintaReconcile}
                  className="px-2.5 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  Prefill Ref &amp; Session ID
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Reference (optional)
                  </label>
                  <input
                    type="text"
                    value={recRef}
                    onChange={(e) => setRecRef(e.target.value)}
                    placeholder="e.g. TRF|2MPT1fy8s|2134788328739065856"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Session ID (optional)
                  </label>
                  <input
                    type="text"
                    value={recSession}
                    onChange={(e) => setRecSession(e.target.value)}
                    placeholder="e.g. 090405261221000936158339406927"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Virtual Account Number (optional)
                  </label>
                  <input
                    type="text"
                    value={recAccount}
                    onChange={(e) => setRecAccount(e.target.value)}
                    placeholder="e.g. 9790272691"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 mt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scanRecentDva}
                    onChange={(e) => setScanRecentDva(e.target.checked)}
                    className="accent-[#AF2EBF]"
                  />
                  <span>Also scan last 50 successful Paystack DVA transfers</span>
                </label>
              </div>

              <button
                type="button"
                disabled={isReconciling}
                onClick={handleRunReconcile}
                className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                {isReconciling ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>{isReconciling ? 'Verifying with Paystack...' : 'Reconcile Now with Paystack'}</span>
              </button>

              {reconcileResult && (
                <div
                  className={`p-3 rounded-2xl border text-xs space-y-2 ${
                    reconcileResult.success
                      ? 'bg-emerald-950/30 border-emerald-700/60 text-emerald-100'
                      : 'bg-rose-950/40 border-rose-700/60 text-rose-100'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    {reconcileResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <span>{reconcileResult.message}</span>
                  </div>
                  {reconcileResult.details && reconcileResult.details.length > 0 && (
                    <div className="max-h-56 overflow-y-auto space-y-1.5 pt-1 border-t border-slate-700/50">
                      {reconcileResult.details.map((d, idx) => (
                        <div
                          key={`${d.reference}-${idx}`}
                          className="p-2 rounded-xl bg-slate-950/60 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-mono font-bold text-white truncate">{d.reference}</div>
                            <div className="text-slate-400">
                              {d.amount ? `₦${d.amount.toLocaleString()} • ` : ''}
                              {d.accountNumber ? `Acc ${d.accountNumber} • ` : ''}
                              {d.message}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase ${outcomeBadgeClass(
                              d.outcome
                            )}`}
                          >
                            {d.outcome}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'webhooks' && (
            <div className="space-y-4">
              <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-2xl space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-300">
                    Active Paystack Webhook Endpoints (both supported)
                  </span>
                  <div className="flex items-center gap-2 text-[10px] font-bold">
                    <span className={secretStatus.secret ? 'text-emerald-400' : 'text-rose-400'}>
                      LIVE Secret: {secretStatus.secret ? 'Configured' : 'Missing'}
                    </span>
                    <span className={secretStatus.webhookSecret ? 'text-emerald-400' : 'text-amber-400'}>
                      Webhook Secret: {secretStatus.webhookSecret ? 'Set' : 'Fallback to Secret Key'}
                    </span>
                  </div>
                </div>
                {(webhookUrls.length > 0 ? webhookUrls : ['/api/webhook/paystack', '/api/paystack-webhook']).map(
                  (url) => (
                    <div
                      key={url}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-[11px] font-mono text-cyan-300"
                    >
                      <span className="truncate">{url}</span>
                      <button
                        type="button"
                        onClick={() => copyText(url, url)}
                        className="shrink-0 p-1 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
                        title="Copy URL"
                      >
                        {copiedKey === url ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">
                  Incoming Webhook Logs ({webhookLogs.length})
                </span>
                <button
                  type="button"
                  onClick={loadWebhookLogs}
                  disabled={isLoadingLogs}
                  className="px-3 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>

              {logsError && (
                <div className="p-3 bg-rose-950/40 border border-rose-700/60 rounded-xl text-xs text-rose-200">
                  {logsError}
                </div>
              )}

              {!isLoadingLogs && webhookLogs.length === 0 ? (
                <div className="p-6 text-center bg-slate-950/50 border border-slate-800 rounded-2xl text-xs text-slate-400">
                  No Paystack webhook calls have been logged yet. Check Paystack Dashboard → Settings → API Keys &amp; Webhooks and confirm your Webhook URL matches one of the endpoints above.
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {webhookLogs.map((log) => {
                    const isOpenRow = expandedLogId === log.id;
                    return (
                      <div
                        key={log.id}
                        className="bg-slate-950/70 border border-slate-800 rounded-2xl overflow-hidden text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedLogId(isOpenRow ? null : log.id)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-900/60 cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isOpenRow ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="font-mono font-bold text-white truncate">
                              {log.event || '(no event)'} • {log.source_path}
                            </span>
                            {log.amount_naira > 0 && (
                              <span className="text-emerald-400 font-bold shrink-0">
                                ₦{log.amount_naira.toLocaleString()}
                              </span>
                            )}
                            {log.account_number && (
                              <span className="text-slate-400 font-mono shrink-0">{log.account_number}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold uppercase ${outcomeBadgeClass(
                                log.outcome
                              )}`}
                            >
                              {log.outcome} ({log.http_status})
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {log.received_at ? new Date(log.received_at).toLocaleString() : ''}
                            </span>
                          </div>
                        </button>
                        {isOpenRow && (
                          <div className="px-3 pb-3 pt-1 border-t border-slate-800 space-y-2 text-[10.5px]">
                            {log.error_message && (
                              <div className="text-rose-300 font-semibold">Error: {log.error_message}</div>
                            )}
                            <div className="text-slate-400">
                              Ref: <span className="font-mono text-white">{log.reference || '—'}</span> • Session:{' '}
                              <span className="font-mono text-white">{log.session_id || '—'}</span> • Name:{' '}
                              <span className="text-white">{log.account_name || '—'}</span> • Sig Valid:{' '}
                              <span className={log.signature_valid ? 'text-emerald-400' : 'text-rose-400'}>
                                {log.signature_valid ? 'YES' : 'NO'}
                              </span>
                            </div>
                            <div>
                              <div className="text-[10px] font-bold uppercase text-slate-500 mb-0.5">Headers</div>
                              <pre className="p-2 bg-slate-900 rounded-xl overflow-x-auto text-[10px] text-slate-300 max-h-28">
                                {log.headers_json}
                              </pre>
                            </div>
                            <div>
                              <div className="text-[10px] font-bold uppercase text-slate-500 mb-0.5">Raw Body</div>
                              <pre className="p-2 bg-slate-900 rounded-xl overflow-x-auto text-[10px] text-cyan-200 max-h-40">
                                {log.raw_body}
                              </pre>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'manual' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-amber-950/30 border border-amber-700/50 rounded-2xl">
                <div className="text-[11px] text-amber-100">
                  Manual credits are strictly logged with your Admin name &amp; ID and protected against duplicate references or session IDs.
                </div>
                <button
                  type="button"
                  onClick={prefillBintaManual}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  Prefill Binta ₦210
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Virtual Account Number
                  </label>
                  <input
                    type="text"
                    value={mcAccountNumber}
                    onChange={(e) => setMcAccountNumber(e.target.value)}
                    placeholder="e.g. 9790272691"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Amount (₦) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={mcAmount}
                    onChange={(e) => setMcAmount(e.target.value)}
                    placeholder="e.g. 210"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Account Name (fallback match)
                  </label>
                  <input
                    type="text"
                    value={mcAccountName}
                    onChange={(e) => setMcAccountName(e.target.value)}
                    placeholder="e.g. NAZNET/BELLO BINTA"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    User ID (optional override)
                  </label>
                  <input
                    type="text"
                    value={mcUserId}
                    onChange={(e) => setMcUserId(e.target.value)}
                    placeholder="PocketBase user ID"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Bank Reference (for idempotency)
                  </label>
                  <input
                    type="text"
                    value={mcReference}
                    onChange={(e) => setMcReference(e.target.value)}
                    placeholder="e.g. TRF|2MPT1fy8s|2134788328739065856"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Session ID (for idempotency)
                  </label>
                  <input
                    type="text"
                    value={mcSessionId}
                    onChange={(e) => setMcSessionId(e.target.value)}
                    placeholder="e.g. 090405261221000936158339406927"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase font-bold text-slate-400 mb-1">
                    Reason / Audit Note
                  </label>
                  <input
                    type="text"
                    value={mcReason}
                    onChange={(e) => setMcReason(e.target.value)}
                    placeholder="e.g. Verified Moniepoint transfer missing webhook"
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded-xl text-xs text-white focus:border-[#AF2EBF] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={isCrediting}
                onClick={handleRunManualCredit}
                className="w-full sm:w-auto px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 cursor-pointer"
              >
                {isCrediting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
                <span>{isCrediting ? 'Crediting Wallet...' : 'Credit User Wallet'}</span>
              </button>

              {manualResult && (
                <div
                  className={`p-3 rounded-2xl border text-xs flex items-center gap-2 font-bold ${
                    manualResult.success
                      ? 'bg-emerald-950/40 border-emerald-700/60 text-emerald-200'
                      : 'bg-rose-950/40 border-rose-700/60 text-rose-200'
                  }`}
                >
                  {manualResult.success ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <span>{manualResult.message}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
