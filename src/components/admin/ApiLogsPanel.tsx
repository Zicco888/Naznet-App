import React, { useState, useEffect, useCallback } from 'react';
import {
  Terminal,
  RefreshCw,
  Search,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  Phone,
  Layers,
  User,
} from 'lucide-react';
import { InlomaxApiLogEntry, adminFetchInlomaxLogs } from '../../lib/inlomax';
import { getAdminPocketBase } from '../../lib/pocketbaseClient';

interface ApiLogsPanelProps {
  showToast: (msg: string) => void;
}

function classifyErrorTone(err?: string, raw?: string): 'invalid' | 'balance' | 'timeout' | 'other' {
  const txt = `${err || ''} ${raw || ''}`.toLowerCase();
  if (/invalid\s*(data\s*)?plan|data\s*plan\s*id.*invalid|invalid\s*variation/.test(txt)) {
    return 'invalid';
  }
  if (/insufficient\s*balance|fund\s*your\s*wallet/.test(txt)) {
    return 'balance';
  }
  if (/timeout|timed out|no response/.test(txt)) {
    return 'timeout';
  }
  return 'other';
}

export const ApiLogsPanel: React.FC<ApiLogsPanelProps> = ({ showToast }) => {
  const [logs, setLogs] = useState<InlomaxApiLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lowBalanceAlert, setLowBalanceAlert] = useState<{
    timestamp: string;
    available: number;
    required: number;
    planLabel: string;
    message: string;
  } | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [actionFilter, setActionFilter] = useState('buy_data');
  const [statusFilter, setStatusFilter] = useState('all');

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      await getAdminPocketBase().catch(() => null);
      const res = await adminFetchInlomaxLogs({
        limit: 180,
        action: actionFilter !== 'all' ? actionFilter : undefined,
      });
      if (!res.success) {
        setErrorMsg(res.message || 'Could not load API logs.');
        return;
      }
      const q = searchQ.trim().toLowerCase();
      const filtered = (res.logs || []).filter((l) => {
        if (statusFilter === 'failed' && l.ok) return false;
        if (statusFilter === 'success' && !l.ok) return false;
        if (!q) return true;
        return JSON.stringify(l).toLowerCase().includes(q);
      });
      setLogs(filtered);
      setLowBalanceAlert(null);
    } finally {
      setIsLoading(false);
    }
  }, [actionFilter, statusFilter, searchQ]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const copyJson = (label: string, text: string) => {
    try {
      navigator.clipboard?.writeText(text);
      showToast(`${label} copied`);
    } catch {
      showToast(`Could not copy ${label}`);
    }
  };

  return (
    <div className="space-y-5 mt-6">
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400 shrink-0">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white tracking-tight">API Logs &amp; Debug Console</h2>
              <p className="text-xs text-slate-400">
                Every VTU purchase &amp; webhook event — full raw Inlomax request/response (keys redacted).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadLogs}
            disabled={isLoading}
            className="px-4 py-2 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-bold transition inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Logs</span>
          </button>
        </div>

        {lowBalanceAlert && (
          <div className="p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/60 text-rose-100 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-black text-rose-200">Low Inlomax Balance Alert</p>
              <p className="mt-0.5">{lowBalanceAlert.message}</p>
            </div>
          </div>
        )}

        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search ref, phone (08160832064), variation ID, plan name, error..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-slate-200 focus:outline-none focus:border-[#AF2EBF]"
          >
            <option value="all">All Actions</option>
            <option value="buy_data">Data Purchases (buy_data)</option>
            <option value="buy_airtime">Airtime Purchases (buy_airtime)</option>
            <option value="buy_electricity">Electricity (buy_electricity)</option>
            <option value="buy_cable">Cable TV (buy_cable)</option>
            <option value="buy_exam_pin">Exam PINs (buy_exam_pin)</option>
            <option value="auto_refund">Auto-Refunds (auto_refund)</option>
            <option value="unmapped_plan_blocked">Blocked / Unmapped Plans</option>
            <option value="sync_services">Service Syncs (sync_services)</option>
            <option value="get_balance">Balance Checks (get_balance)</option>
            <option value="save_key">Key &amp; Env Updates (save_key)</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-slate-200 focus:outline-none focus:border-[#AF2EBF]"
          >
            <option value="all">All Statuses</option>
            <option value="failed">Failed Only</option>
            <option value="success">Success Only</option>
          </select>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-700/60 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
      </div>

      {isLoading && logs.length === 0 ? (
        <div className="bg-slate-900/80 border border-slate-800 rounded-3xl py-16 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
          <span>Loading API logs...</span>
        </div>
      ) : logs.length === 0 ? (
        <div className="bg-slate-900/80 border border-slate-800 rounded-3xl py-16 text-center text-slate-400 text-xs space-y-1">
          <p className="font-bold text-slate-200">No matching API logs found</p>
          <p>Try switching Action filter to &ldquo;All Actions&rdquo; or run a Test Buy in Pricing Management.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {logs.map((log) => {
            const rawRespText =
              log.rawResponse ||
              (typeof log.response === 'string'
                ? log.response
                : JSON.stringify(log.response ?? null, null, 2));
            const reqText = JSON.stringify(log.request ?? null, null, 2);
            const tone = classifyErrorTone(log.error, rawRespText);
            return (
              <div
                key={log.id}
                className={`bg-slate-900/95 border rounded-3xl p-4 space-y-3 ${
                  !log.ok && tone === 'invalid'
                    ? 'border-rose-500/70'
                    : !log.ok && tone === 'balance'
                    ? 'border-amber-500/70'
                    : !log.ok
                    ? 'border-rose-800/70'
                    : 'border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-black border ${
                        log.ok
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-200 border-rose-500/50'
                      }`}
                    >
                      {log.ok ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <AlertTriangle className="w-3 h-3" />
                      )}
                      HTTP {log.responseStatus ?? 'TIMEOUT'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono font-bold text-purple-300 uppercase">
                      {log.action}
                    </span>
                    {log.environment && (
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase border ${
                          log.environment === 'sandbox'
                            ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        }`}
                      >
                        {log.environment}
                      </span>
                    )}
                    <span className="text-xs font-mono font-bold text-white">{log.reference}</span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {new Date(log.timestamp).toLocaleString()} • {log.durationMs}ms
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyJson('Request JSON', reqText)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Req
                    </button>
                    <button
                      type="button"
                      onClick={() => copyJson('Raw Response', rawRespText)}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Raw Res
                    </button>
                  </div>
                </div>

                {log.fullUrl && (
                  <div className="px-3 py-1.5 rounded-xl bg-slate-950/90 border border-slate-800/80 text-[11px] font-mono text-sky-300 break-all">
                    <span className="text-slate-500 font-bold mr-2">{log.method}</span>
                    {log.fullUrl}
                  </div>
                )}

                {/* Structured Purchase Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-[11px]">
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500 flex items-center gap-1">
                      <User className="w-2.5 h-2.5" /> User
                    </span>
                    <span className="font-semibold text-slate-200 break-words">
                      {log.userName || log.userId || '—'}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500 flex items-center gap-1">
                      <Phone className="w-2.5 h-2.5" /> Phone Sent
                    </span>
                    <span className="font-mono font-bold text-white">
                      {log.phoneSent || String(log.request?.mobile_number || '—')}
                    </span>
                    {log.phoneRaw && log.phoneRaw !== log.phoneSent && (
                      <span className="block text-[9px] font-mono text-slate-500">
                        raw: {log.phoneRaw}
                      </span>
                    )}
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500 flex items-center gap-1">
                      <Layers className="w-2.5 h-2.5" /> Plan Name
                    </span>
                    <span className="font-bold text-slate-100">{log.planName || '—'}</span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500">Plan ID Sent</span>
                    <span className="font-mono text-slate-300 break-all">
                      {log.planIdSent || '—'}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500">
                      Variation ID Sent
                    </span>
                    <span className="font-mono font-black text-purple-300">
                      {log.variationIdSent || String(log.request?.plan ?? '—')}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500">Network</span>
                    <span className="font-mono font-bold text-slate-200">
                      {log.networkSent || String(log.request?.network ?? '—')}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500">Data Type</span>
                    <span className="font-bold text-amber-300">
                      {log.dataTypeSent || String(log.request?.plan_type || '—')}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-950/80 border border-slate-800/80">
                    <span className="block text-[9px] uppercase font-bold text-slate-500">Amount</span>
                    <span className="font-mono font-bold text-emerald-300">
                      {log.amountSent !== undefined ? `₦${Number(log.amountSent).toLocaleString()}` : '—'}
                    </span>
                  </div>
                </div>

                {!log.ok && (
                  <div
                    className={`px-3 py-2 rounded-xl border text-xs font-bold break-words ${
                      tone === 'invalid'
                        ? 'bg-rose-950/90 border-rose-500 text-rose-200'
                        : tone === 'balance'
                        ? 'bg-amber-950/80 border-amber-500 text-amber-200'
                        : 'bg-rose-950/60 border-rose-800 text-rose-200'
                    }`}
                  >
                    <span className="uppercase text-[10px] tracking-wider mr-2 opacity-80">
                      Provider Message:
                    </span>
                    <span>{log.error || rawRespText || 'No response from provider - Timeout after 30s'}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="bg-black/60 border border-slate-800 rounded-2xl p-3 space-y-1.5">
                    <span className="block text-[10px] uppercase font-black tracking-wider text-purple-300">
                      Full Request JSON Sent to Inlomax
                    </span>
                    <pre className="text-[11px] font-mono text-slate-200 whitespace-pre-wrap break-all max-h-60 overflow-y-auto">
                      {reqText}
                    </pre>
                  </div>
                  <div className="bg-black/60 border border-emerald-900/60 rounded-2xl p-3 space-y-1.5">
                    <span className="block text-[10px] uppercase font-black tracking-wider text-emerald-400">
                      Full Raw Response JSON (HTTP {log.responseStatus ?? 'TIMEOUT'})
                    </span>
                    <pre className="text-[11px] font-mono text-emerald-200 whitespace-pre-wrap break-all max-h-60 overflow-y-auto">
                      {rawRespText || '(empty response body)'}
                    </pre>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
