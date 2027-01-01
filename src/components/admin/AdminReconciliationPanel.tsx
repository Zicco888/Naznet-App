import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Scale } from 'lucide-react';
import { buildStaffAuthHeaders } from '../../lib/staffManagement';

interface ReconciliationDifference {
  userId: string;
  name: string;
  email: string;
  wallet: 'VTU' | 'EasyBuy' | 'Bonus' | 'Commission' | string;
  stored: number;
  ledger: number;
  diff: number;
  note?: string;
}

interface ReconciliationReport {
  generatedAt: string;
  mode: string;
  cached?: boolean;
  totalUsers: number;
  totalTransactions: number;
  differences: ReconciliationDifference[];
  errors?: string[];
}

function formatNaira(value: number): string {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  return `${num < 0 ? '-' : ''}₦${abs.toLocaleString('en-NG')}`;
}

export const AdminReconciliationPanel: React.FC<{
  onToast?: (msg: string) => void;
}> = ({ onToast }) => {
  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runCheck = useCallback(
    async (cachedOnly = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/admin/reconciliation${cachedOnly ? '?cached=1' : ''}`,
          {
            method: 'GET',
            headers: buildStaffAuthHeaders({ Accept: 'application/json' }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok || !data?.success) {
          throw new Error(data?.message || `Failed to load reconciliation report (${res.status})`);
        }
        setReport({
          generatedAt: String(data.generatedAt || new Date().toISOString()),
          mode: String(data.mode || 'READ_ONLY_AUDIT'),
          cached: Boolean(data.cached),
          totalUsers: Number(data.totalUsers || 0),
          totalTransactions: Number(data.totalTransactions || 0),
          differences: Array.isArray(data.differences) ? data.differences : [],
          errors: Array.isArray(data.errors) ? data.errors : [],
        });
        if (!cachedOnly) {
          onToast?.(
            `Reconciliation complete: ${Array.isArray(data.differences) ? data.differences.length : 0} discrepancy(ies) found.`
          );
        }
      } catch (err: any) {
        setError(err?.message || 'Unable to run reconciliation check.');
      } finally {
        setLoading(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    runCheck(true);
  }, [runCheck]);

  const diffCount = report?.differences.length ?? 0;

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Daily Balance Reconciliation</h3>
            <p className="text-[11px] text-slate-400">
              Read-only check comparing stored wallet balances against transaction ledger (VTU, EasyBuy, Bonus, Commission).
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => runCheck(false)}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          Run Reconciliation
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {report && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Users Scanned</div>
              <div className="text-lg font-black text-white mt-0.5">{report.totalUsers}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Transactions</div>
              <div className="text-lg font-black text-white mt-0.5">{report.totalTransactions}</div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Discrepancies</div>
              <div
                className={`text-lg font-black mt-0.5 ${
                  diffCount > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {diffCount}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Last Checked</div>
              <div className="text-[11px] font-bold text-slate-200 mt-1">
                {new Date(report.generatedAt).toLocaleString('en-NG')}
              </div>
            </div>
          </div>

          {diffCount === 0 ? (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              All stored wallet balances match their transaction ledgers exactly.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="rounded-2xl border border-amber-500/30 bg-amber-950/30 px-4 py-2.5 flex items-center gap-2 text-xs text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                Read-only report: no balances were modified automatically. Corrections require an approved ADJUSTMENT transaction.
              </div>
              <div className="overflow-x-auto rounded-2xl border border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">User</th>
                      <th className="px-3.5 py-2.5 font-semibold">Wallet</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Stored</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Ledger</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 bg-slate-900/50">
                    {report.differences.map((row) => (
                      <tr key={`${row.userId}-${row.wallet}`}>
                        <td className="px-3.5 py-2.5">
                          <div className="font-bold text-white">{row.name}</div>
                          <div className="text-[10px] text-slate-400">{row.email || row.userId}</div>
                          {row.note && (
                            <div className="text-[10px] text-amber-300/90 mt-0.5">{row.note}</div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-200">{row.wallet}</td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-200">
                          {formatNaira(row.stored)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-200">
                          {formatNaira(row.ledger)}
                        </td>
                        <td
                          className={`px-3.5 py-2.5 text-right font-mono font-bold ${
                            row.diff > 0 ? 'text-rose-400' : 'text-amber-400'
                          }`}
                        >
                          {row.diff > 0 ? `+${formatNaira(row.diff)}` : formatNaira(row.diff)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
