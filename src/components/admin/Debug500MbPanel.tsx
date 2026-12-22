import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Loader2,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  Terminal,
  Zap,
} from 'lucide-react';
import {
  adminFetchDebug500Mb,
  adminRunDebug500MbTestBuy,
  Debug500MbResponse,
  Debug500MbStrategy,
  Debug500MbTestResponse,
} from '../../lib/plusOneData';

interface Debug500MbPanelProps {
  showToast: (msg: string) => void;
}

export const Debug500MbPanel: React.FC<Debug500MbPanelProps> = ({ showToast }) => {
  const [data, setData] = useState<Debug500MbResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [phone, setPhone] = useState('08160832064');
  const [selectedLivePlanId, setSelectedLivePlanId] = useState<string>('');
  const [isRunningTest, setIsRunningTest] = useState(false);
  const [activeStrategy, setActiveStrategy] = useState<Debug500MbStrategy | null>(null);
  const [testResult, setTestResult] = useState<Debug500MbTestResponse | null>(null);

  const loadLiveDebug = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminFetchDebug500Mb();
      setData(res);
      if (res.liveMtn500Plans && res.liveMtn500Plans.length > 0) {
        setSelectedLivePlanId((prev) => {
          if (prev && res.liveMtn500Plans!.some((p) => p.livePlanId === prev)) return prev;
          const preferred =
            res.liveMtn500Plans!.find((p) => p.type.toLowerCase().includes('share')) ||
            res.liveMtn500Plans!.find((p) => p.type.toLowerCase().includes('gifting')) ||
            res.liveMtn500Plans![0];
          return preferred.livePlanId;
        });
      }
      if (!res.success && res.error) {
        showToast(res.error);
      }
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadLiveDebug();
  }, [loadLiveDebug]);

  const copyText = (text: string, label: string) => {
    try {
      void navigator.clipboard.writeText(text);
      showToast(`${label} copied`);
    } catch {
      showToast('Copy failed');
    }
  };

  const runLiveTest = async (strategy: Debug500MbStrategy) => {
    const cleanPhone = phone.trim();
    if (!cleanPhone) {
      showToast('Enter a valid Nigerian phone number');
      return;
    }
    const chosenLive = data?.liveMtn500Plans?.find((p) => p.livePlanId === selectedLivePlanId);
    setIsRunningTest(true);
    setActiveStrategy(strategy);
    setTestResult(null);
    try {
      const res = await adminRunDebug500MbTestBuy({
        phone: cleanPhone,
        livePlanId: chosenLive?.livePlanId || undefined,
        livePlanType: chosenLive?.type || undefined,
        strategy,
      });
      setTestResult(res);
      if (res.success) {
        showToast('LIVE MTN 500MB Test Buy SUCCEEDED!');
      } else {
        showToast(res.message || 'Live test finished — check full raw response below.');
      }
    } finally {
      setIsRunningTest(false);
      setActiveStrategy(null);
    }
  };

  const comparisonRows = data?.comparisonRows || [];
  const hasMismatch = comparisonRows.some((r) => !r.isSame);
  const livePlans = data?.liveMtn500Plans || [];
  const networkMapping = data?.networkMapping || [];
  const selectedPlanObj = livePlans.find((p) => p.livePlanId === selectedLivePlanId) || null;

  return (
    <div className="space-y-5 mt-5">
      {/* Top Status Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-200 text-[10px] font-black uppercase tracking-wider">
              Hard Debug Mode • Live API Only
            </span>
            {typeof data?.balance === 'number' && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono font-bold tabular-nums">
                PlusOneData Balance: ₦
                {data.balance.toLocaleString('en-NG', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            )}
          </div>
          <h2 className="text-lg font-black text-white">Debug 500MB — Live vs Local Comparison</h2>
          <p className="text-xs text-slate-400">
            Calls PlusOneData <span className="font-mono text-slate-200">GET /api/data/plans/</span>{' '}
            directly every refresh. Test Buy NEVER reads from the local database.
          </p>
          {data?.checkedAt && (
            <p className="text-[11px] text-slate-500 font-mono">
              Endpoint: {data.endpointUsed || 'https://plusonedata.com/api/data/plans/'} • HTTP{' '}
              {data.httpStatus ?? '—'} • Checked {new Date(data.checkedAt).toLocaleTimeString()}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={isLoading}
          onClick={loadLiveDebug}
          className="px-4 py-2.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9625A4] text-white text-xs font-black inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          <span>{isLoading ? 'Fetching Live...' : 'Re-Fetch Live Plans'}</span>
        </button>
      </div>

      {/* Error banner if FETCH_PLANS failed */}
      {data && !data.success && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-950/70 p-4 flex items-start gap-3 text-rose-100">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-black">Could not fetch live PlusOneData catalog</p>
            <p className="font-mono break-words">{data.error || 'Unknown provider error'}</p>
          </div>
        </div>
      )}

      {/* SECTION 1: LIVE VS LOCAL COMPARISON TABLE */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-black text-white uppercase tracking-wider">
              1. Local DB vs Live PlusOneData ID (MTN 500MB)
            </h3>
          </div>
          {!isLoading && comparisonRows.length > 0 && (
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-black border ${
                hasMismatch
                  ? 'bg-rose-500/20 text-rose-200 border-rose-500'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/50'
              }`}
            >
              {hasMismatch ? 'MISMATCH FOUND' : 'ALL IDs MATCH LIVE'}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-800/70 text-slate-300 uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-3 rounded-l-xl">Type</th>
                <th className="py-3 px-3">Column 1: Local Plan ID</th>
                <th className="py-3 px-3">Column 2: Live PlusOneData ID</th>
                <th className="py-3 px-3">Column 3: Are they SAME?</th>
                <th className="py-3 px-3">Network ID (Live / Local)</th>
                <th className="py-3 px-3 rounded-r-xl">Price (Live cost / display)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
                      Calling PlusOneData FETCH_PLANS live...
                    </span>
                  </td>
                </tr>
              ) : comparisonRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No MTN 500MB plans found.
                  </td>
                </tr>
              ) : (
                comparisonRows.map((row, idx) => (
                  <tr
                    key={`${row.type}-${row.livePlanId}-${idx}`}
                    className={!row.isSame ? 'bg-rose-950/40' : 'hover:bg-slate-800/40'}
                  >
                    <td className="py-3 px-3 font-bold text-white whitespace-nowrap">{row.type}</td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 font-mono font-bold text-slate-100">
                        {row.localPlanId}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-1 rounded-lg bg-purple-500/20 border border-purple-500/50 font-mono font-black text-purple-200">
                        {row.livePlanId}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {row.isSame ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/50 text-emerald-300 font-black">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>YES</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-black shadow-md shadow-rose-900/40">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>NO — MISMATCH - This is why it fails</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-300 whitespace-nowrap">
                      {String(row.liveNetworkId)} / {String(row.localNetworkId)}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-200 whitespace-nowrap">
                      ₦{row.livePrice || '—'} / ₦{row.liveDisplayPrice || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 2: LIVE NETWORK MAPPING CONFIRMATION */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Zap className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-black text-white uppercase tracking-wider">
            2. Live Network ID Mapping Confirmation
          </h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {networkMapping.map((net) => (
            <div
              key={`${net.network}-${net.liveId}`}
              className={`p-3.5 rounded-2xl border ${
                net.match
                  ? 'bg-slate-950 border-emerald-500/40'
                  : 'bg-rose-950/40 border-rose-500'
              }`}
            >
              <p className="text-xs font-black text-white">{net.network}</p>
              <p className="text-xs font-mono text-slate-300 mt-1">
                Live ID: <span className="font-black text-purple-300">{String(net.liveId)}</span>
              </p>
              <p className="text-[11px] font-mono text-slate-400">
                App Config: {net.configuredId ?? '—'}
              </p>
              <span
                className={`mt-2 inline-block text-[10px] font-black px-2 py-0.5 rounded-full ${
                  net.match
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {net.match ? 'MATCH' : 'SWAPPED / MISMATCH'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION 3: EXACT RAW FIELDS FROM LIVE FETCH_PLANS */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-black text-white uppercase tracking-wider">
            3. Exact Raw Fields Returned by PlusOneData (MTN 500MB)
          </h3>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {livePlans.map((lp) => (
            <div
              key={`${lp.type}-${lp.livePlanId}`}
              className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white">
                  MTN {lp.name || lp.size} ({lp.type})
                </span>
                <button
                  type="button"
                  onClick={() => copyText(JSON.stringify(lp.rawFields, null, 2), 'Raw JSON')}
                  className="text-[10px] font-bold text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  Copy
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] font-mono">
                <span className="text-slate-400">id:</span>
                <span className="text-purple-300 font-black">{lp.livePlanId}</span>
                <span className="text-slate-400">network:</span>
                <span className="text-slate-100">
                  {String(lp.networkId)} ({lp.networkName})
                </span>
                <span className="text-slate-400">price:</span>
                <span className="text-emerald-300">₦{lp.price || '—'}</span>
                <span className="text-slate-400">display_price:</span>
                <span className="text-amber-300">₦{lp.displayPrice || '—'}</span>
                <span className="text-slate-400">type:</span>
                <span className="text-slate-100">{lp.type}</span>
                <span className="text-slate-400">validity_days:</span>
                <span className="text-slate-100">{lp.validityDays || '—'}</span>
              </div>
              <pre className="text-[10px] leading-relaxed font-mono text-emerald-200 bg-black/50 p-2.5 rounded-xl overflow-x-auto max-h-40">
                {JSON.stringify(lp.rawFields, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      </div>

      {/* SECTION 4: TEST BUY USING LIVE ID ONLY */}
      <div className="bg-slate-900 border-2 border-purple-500/40 rounded-3xl p-5 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Play className="w-4 h-4 text-purple-400" />
            <h3 className="text-sm font-black text-white uppercase tracking-wider">
              4. Test Buy MTN 500MB (Uses LIVE ID Only — Never Local DB)
            </h3>
          </div>
          <p className="text-xs text-slate-400">
            Re-fetches <span className="font-mono text-slate-200">FETCH_PLANS</span> live before
            sending, never charges any user wallet, and prints the FULL raw request and response.
            Auto-Probe stops immediately on the first success or pending response so it never double-buys.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Test Phone Number
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="08160832064"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-sm focus:outline-none focus:border-purple-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
              Select LIVE MTN 500MB Plan
            </label>
            <select
              value={selectedLivePlanId}
              onChange={(e) => setSelectedLivePlanId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm font-bold focus:outline-none focus:border-purple-500"
            >
              {livePlans.length === 0 && <option value="">No live plans loaded</option>}
              {livePlans.map((lp) => (
                <option key={lp.livePlanId} value={lp.livePlanId}>
                  {lp.type} — Live ID #{lp.livePlanId} (₦{lp.price} / display ₦{lp.displayPrice})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isRunningTest || !selectedPlanObj}
            onClick={() => runLiveTest('auto_probe')}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-rose-600 hover:opacity-95 text-white text-xs font-black inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {isRunningTest && activeStrategy === 'auto_probe' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>Auto-Test All Payload Strategies</span>
          </button>
          <button
            type="button"
            disabled={isRunningTest || !selectedPlanObj}
            onClick={() => runLiveTest('standard')}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-bold cursor-pointer disabled:opacity-50"
          >
            1. Standard (network: 1, plan)
          </button>
          <button
            type="button"
            disabled={isRunningTest || !selectedPlanObj}
            onClick={() => runLiveTest('network_string')}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-bold cursor-pointer disabled:opacity-50"
          >
            2. String Network ("MTN")
          </button>
          <button
            type="button"
            disabled={isRunningTest || !selectedPlanObj}
            onClick={() => runLiveTest('plan_and_variation_id')}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-bold cursor-pointer disabled:opacity-50"
          >
            3. Both plan + variation_id
          </button>
          <button
            type="button"
            disabled={isRunningTest || !selectedPlanObj}
            onClick={() => runLiveTest('all_id_fields')}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-bold cursor-pointer disabled:opacity-50"
          >
            4. plan + variation_id + data_plan
          </button>
        </div>

        {/* FULL RAW RESULTS FOR EVERY ATTEMPT */}
        {testResult && (
          <div className="space-y-3 pt-2">
            {testResult.message && (!testResult.attempts || testResult.attempts.length === 0) && (
              <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500 text-rose-100 text-xs font-mono">
                {testResult.message}
              </div>
            )}
            {(testResult.attempts || []).map((att) => (
              <div
                key={att.reference}
                className={`rounded-2xl border-2 p-4 space-y-3 ${
                  att.succeeded
                    ? 'bg-emerald-950/40 border-emerald-500'
                    : 'bg-slate-950 border-rose-500/70'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        att.succeeded
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-rose-600 text-white'
                      }`}
                    >
                      {att.succeeded ? 'SUCCESS' : 'FAILED'}
                    </span>
                    <span className="text-xs font-black text-white">{att.label}</span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400">
                    HTTP {att.httpStatus ?? 'TIMEOUT'} • {att.durationMs}ms • {att.reference}
                  </span>
                </div>

                {att.extractedError && !att.succeeded && (
                  <div className="p-2.5 rounded-xl bg-rose-950/80 border border-rose-500/60 text-rose-200 text-xs font-bold">
                    Extracted Provider Error: {att.extractedError}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-sky-400">
                        FULL Request JSON Sent
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(JSON.stringify(att.requestPayload, null, 2), 'Request JSON')
                        }
                        className="text-[10px] text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        Copy
                      </button>
                    </div>
                    <pre className="text-[11px] font-mono text-sky-200 bg-black/60 border border-slate-800 rounded-xl p-3 overflow-x-auto">
                      {JSON.stringify(att.requestPayload, null, 2)}
                    </pre>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-amber-400">
                        FULL Raw Response JSON (Unhidden)
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(att.rawResponse, 'Raw Response')}
                        className="text-[10px] text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        Copy
                      </button>
                    </div>
                    <pre className="text-[11px] font-mono text-amber-200 bg-black/60 border border-slate-800 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap break-words">
                      {att.rawResponse || JSON.stringify(att.parsedResponse ?? null, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
