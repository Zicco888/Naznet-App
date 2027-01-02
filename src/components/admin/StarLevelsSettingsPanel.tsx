import React, { useEffect, useState } from 'react';
import {
  Star,
  Save,
  RotateCcw,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_STAR_LEVELS,
  getStarProgress,
  type StarLevelConfigItem,
} from '../../utils/starLogic';
import { fetchStarLevels, saveAdminStarLevels } from '../../lib/starLevels';

interface StarLevelsSettingsPanelProps {
  onNotify?: (message: string) => void;
}

export const StarLevelsSettingsPanel: React.FC<StarLevelsSettingsPanelProps> = ({ onNotify }) => {
  const [levels, setLevels] = useState<StarLevelConfigItem[]>(
    DEFAULT_STAR_LEVELS.map((l) => ({ ...l }))
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<{
    at?: string;
    by?: string;
    version?: number;
    recordId?: string;
  }>({});
  const [previewTx, setPreviewTx] = useState<number>(12);

  const loadSettings = async () => {
    setLoading(true);
    setError(null);
    const res = await fetchStarLevels({ force: true });
    if (!res.success) {
      setError(res.error || 'Could not load Star Levels from database.');
    } else {
      setLevels(res.starLevels.map((l) => ({ ...l })));
      setLastUpdated({
        at: res.updatedAt,
        by: res.updatedBy,
        version: res.version,
        recordId: res.recordId,
      });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const updateRow = (index: number, field: 'name' | 'minTx', rawValue: string) => {
    setSuccessMsg(null);
    setError(null);
    setLevels((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'name') {
          return { ...item, name: rawValue.slice(0, 32) };
        }
        const cleaned = rawValue.replace(/\D/g, '');
        const num = cleaned === '' ? 0 : Math.floor(Number(cleaned));
        return { ...item, minTx: item.star === 1 ? 0 : num };
      })
    );
  };

  const validate = (rows: StarLevelConfigItem[]): string | null => {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row.name.trim()) {
        return `Level Name for Star ${row.star} cannot be empty.`;
      }
      if (row.star === 1 && row.minTx !== 0) {
        return 'Star 1 minimum transactions must remain 0.';
      }
      if (i > 0 && row.minTx <= rows[i - 1].minTx) {
        return `Star ${row.star} (${row.name}) must require more transactions than Star ${
          rows[i - 1].star
        } (${rows[i - 1].minTx}).`;
      }
    }
    return null;
  };

  const handleSave = async () => {
    setSuccessMsg(null);
    setError(null);
    const normalized: StarLevelConfigItem[] = levels.map((l) => ({
      star: l.star,
      name: l.name.trim().toUpperCase(),
      minTx: l.star === 1 ? 0 : Math.max(0, Math.floor(Number(l.minTx) || 0)),
    }));
    const validationError = validate(normalized);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    const res = await saveAdminStarLevels(normalized, lastUpdated.version);
    setSaving(false);

    if (!res.success || !res.verified || !res.starLevels) {
      const msg = res.message || 'Could not save and verify Star Levels settings.';
      setError(msg);
      onNotify?.(msg);
      return;
    }

    // Always display the exact verified read-back values returned from PocketBase
    setLevels(res.starLevels.map((l) => ({ ...l })));
    setLastUpdated({
      at: res.updatedAt,
      by: res.updatedBy,
      version: res.version,
      recordId: res.recordId,
    });
    const msg =
      res.message || 'Star Levels saved and verified from database!';
    setSuccessMsg(msg);
    onNotify?.(msg);
  };

  const handleResetDefaults = () => {
    setError(null);
    setSuccessMsg(null);
    setLevels(DEFAULT_STAR_LEVELS.map((l) => ({ ...l })));
  };

  const previewProgress = getStarProgress(previewTx, levels);

  return (
    <div className="space-y-6 pt-2">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-white flex items-center gap-2">
            <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
            Star Levels / Loyalty Settings
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
            Set the Level Name and minimum number of{' '}
            <strong className="text-slate-200">successful transactions</strong> (Buy Data, Airtime,
            Electricity, Exam PIN, Fund Wallet, EasyBuy payment) required for each star. Saving
            updates all users immediately without rebuilding the app.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSettings}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white flex items-center gap-2 transition cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Main Editable Table Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-white">Configure Star Requirements</h3>
            {(lastUpdated.at || lastUpdated.version) && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                {lastUpdated.version ? `v${lastUpdated.version} • ` : ''}
                Last saved:{' '}
                {lastUpdated.at
                  ? new Date(lastUpdated.at).toLocaleString('en-NG', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Not yet recorded'}
                {lastUpdated.by ? ` by ${lastUpdated.by}` : ''}
                {lastUpdated.recordId ? ` • ID: ${lastUpdated.recordId}` : ''}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
        </div>

        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
            <span className="text-xs font-semibold">Loading star level settings...</span>
          </div>
        ) : (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[460px]">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-black uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 px-3">Star</th>
                    <th className="py-2.5 px-3">Level Name</th>
                    <th className="py-2.5 px-3">Min Transactions Required</th>
                    <th className="py-2.5 px-3">Stars Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {levels.map((row, idx) => (
                    <tr key={row.star} className="hover:bg-slate-800/30 transition">
                      <td className="py-3 px-3">
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 font-black text-sm">
                          {row.star}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) => updateRow(idx, 'name', e.target.value)}
                          placeholder={DEFAULT_STAR_LEVELS[idx].name}
                          className="w-full max-w-[200px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-black uppercase text-white tracking-wide focus:outline-none focus:border-amber-400"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={row.star === 1 ? 0 : 1}
                            step={1}
                            value={row.minTx}
                            disabled={row.star === 1}
                            onChange={(e) => updateRow(idx, 'minTx', e.target.value)}
                            className={`w-28 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm font-black tabular-nums focus:outline-none focus:border-amber-400 ${
                              row.star === 1
                                ? 'text-slate-500 cursor-not-allowed'
                                : 'text-white'
                            }`}
                          />
                          <span className="text-[11px] text-slate-400 font-medium">
                            {row.star === 1 ? 'base level' : 'and above'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`w-4 h-4 ${
                                s <= row.star
                                  ? 'text-amber-400 fill-amber-400'
                                  : 'text-slate-600 fill-transparent'
                              }`}
                            />
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {error && (
              <div className="rounded-2xl bg-rose-950/60 border border-rose-700/50 p-3 flex items-center gap-2 text-xs font-semibold text-rose-200">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="rounded-2xl bg-emerald-950/60 border border-emerald-700/50 p-3 flex items-center gap-2 text-xs font-semibold text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800">
              <p className="text-[11px] text-slate-400">
                Saved directly to Database (<code className="text-purple-300">settings.starLevels</code>)
                and recalculated across all users on save.
              </p>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 text-slate-950 text-xs font-black flex items-center gap-2 transition shadow-lg shadow-amber-500/20 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving &amp; Updating Users...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save Changes</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Preview Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-400" />
            <h3 className="text-sm font-black text-white">Live User Display Preview</h3>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 font-semibold">
            <span>Test Tx Count:</span>
            <input
              type="number"
              min={0}
              value={previewTx}
              onChange={(e) => setPreviewTx(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              className="w-20 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white font-black tabular-nums focus:outline-none focus:border-purple-400"
            />
          </label>
        </div>

        <div className="rounded-2xl bg-gradient-to-br from-[#AF2EBF] to-[#7C3AED] p-4 max-w-sm text-white space-y-2 shadow-lg">
          <span className="text-[11px] font-black uppercase tracking-widest text-white">
            {previewProgress.level}
          </span>
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((idx) => (
              <Star
                key={idx}
                className={`w-5 h-5 ${
                  idx <= previewProgress.stars
                    ? 'text-[#FFD700] fill-[#FFD700]'
                    : 'text-white/40 fill-transparent'
                }`}
              />
            ))}
          </div>
          <div className="w-full h-1.5 bg-white/25 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#FFD700] rounded-full transition-all duration-300"
              style={{ width: `${previewProgress.progressPercent}%` }}
            />
          </div>
          <p className="text-[11px] font-semibold text-purple-100">
            {previewProgress.isMaxLevel
              ? `${previewProgress.totalTransactions} Transactions | Max Level Reached!`
              : `${previewProgress.totalTransactions} Transactions | ${previewProgress.remainingToNext} more to reach ${previewProgress.nextTier!.name} - Star ${previewProgress.nextTier!.star}`}
          </p>
        </div>
      </div>
    </div>
  );
};
