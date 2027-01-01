import React, { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Star,
  Calendar,
  Percent,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ShieldCheck,
  Tag,
  Zap,
  Play,
  Clock,
  Users,
} from 'lucide-react';
import {
  ALL_EASYBUY_DURATIONS,
  DEFAULT_EASYBUY_SETTINGS,
  EasyBuyDurationWeeks,
  EasyBuySettings,
  calculateEasyBuyPlan,
  getEasyBuySettings,
  normalizeEasyBuySettings,
} from '../../utils/easyBuyStorage';
import {
  fetchEasyBuySettingsFromServer,
  saveEasyBuySettingsToServer,
  runEasyBuyAutoDeductOnServer,
} from '../../lib/easyBuyApi';

interface EasyBuySettingsPanelProps {
  onNotify?: (msg: string) => void;
  onSaveOverride?: (
    next: EasyBuySettings
  ) => Promise<{ success: boolean; settings?: EasyBuySettings; message?: string }>;
}

export const EasyBuySettingsPanel: React.FC<EasyBuySettingsPanelProps> = ({
  onNotify,
  onSaveOverride,
}) => {
  const [settings, setSettings] = useState<EasyBuySettings>(() => getEasyBuySettings());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningAutoDeduct, setRunningAutoDeduct] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    fetchEasyBuySettingsFromServer().then((loaded) => {
      if (!active) return;
      setSettings(normalizeEasyBuySettings(loaded));
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const toggleDuration = (weeks: EasyBuyDurationWeeks) => {
    setSettings((prev) => {
      const enabledCount = prev.durations.filter((d) => d.enabled).length;
      const target = prev.durations.find((d) => d.weeks === weeks);
      if (target?.enabled && enabledCount <= 1) {
        setStatusMsg({ ok: false, text: 'At least one EasyBuy duration must remain enabled.' });
        return prev;
      }
      return {
        ...prev,
        durations: prev.durations.map((d) =>
          d.weeks === weeks ? { ...d, enabled: !d.enabled } : d
        ),
      };
    });
  };

  const updateDurationInterest = (weeks: EasyBuyDurationWeeks, val: string) => {
    const num = Math.max(0, Math.min(100, Number(val) || 0));
    setSettings((prev) => ({
      ...prev,
      durations: prev.durations.map((d) =>
        d.weeks === weeks ? { ...d, interestPercent: num } : d
      ),
    }));
  };

  const updateStarLimit = (
    stars: 2 | 3 | 4 | 5,
    field: 'minAmount' | 'maxAmount',
    val: string
  ) => {
    const num = Math.max(0, Math.round(Number(val) || 0));
    setSettings((prev) => ({
      ...prev,
      starLimits: prev.starLimits.map((l) =>
        l.stars === stars ? { ...l, [field]: num } : l
      ),
    }));
  };

  const updatePriceMapping = (
    field: 'star2Max' | 'star3Max' | 'star4Max' | 'star5Max',
    val: string
  ) => {
    const num = Math.max(1000, Math.round(Number(val) || 0));
    setSettings((prev) => ({
      ...prev,
      priceStarMapping: {
        ...prev.priceStarMapping,
        [field]: num,
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    const normalized = normalizeEasyBuySettings(settings);
    const res = onSaveOverride
      ? await onSaveOverride(normalized)
      : await saveEasyBuySettingsToServer(normalized);
    setSaving(false);
    if (res.success) {
      if (res.settings) setSettings(res.settings);
      setStatusMsg({ ok: true, text: res.message || 'EasyBuy settings saved!' });
      onNotify?.('EasyBuy settings updated across the app!');
    } else {
      setStatusMsg({ ok: false, text: res.message || 'Failed to save settings.' });
    }
  };

  const toggleStarDuration = (star: 2 | 3 | 4 | 5, weeks: EasyBuyDurationWeeks) => {
    setSettings((prev) => {
      const current = prev.durationByStar?.[star] || [4];
      const exists = current.includes(weeks);
      if (exists && current.length <= 1) {
        setStatusMsg({
          ok: false,
          text: `${star} Stars must keep at least 1 allowed EasyBuy duration.`,
        });
        return prev;
      }
      const next = exists
        ? current.filter((w) => w !== weeks)
        : [...current, weeks].sort((a, b) => a - b);
      return {
        ...prev,
        durationByStar: {
          ...prev.durationByStar,
          [star]: next,
        },
      };
    });
  };

  const handleRunAutoDeductNow = async () => {
    setRunningAutoDeduct(true);
    setStatusMsg(null);
    const res = await runEasyBuyAutoDeductOnServer();
    setRunningAutoDeduct(false);
    setStatusMsg({
      ok: res.success,
      text: res.message || (res.success ? 'Auto-Deduct check finished.' : 'Auto-Deduct failed.'),
    });
    if (res.success && res.message) {
      onNotify?.(res.message);
    }
  };

  const handleResetDefaults = () => {
    setSettings(normalizeEasyBuySettings(DEFAULT_EASYBUY_SETTINGS));
    setStatusMsg({ ok: true, text: 'Defaults restored in form — click Save Settings to apply.' });
  };

  const sample2w = calculateEasyBuyPlan(52000, 2, settings);
  const sample12w = calculateEasyBuyPlan(52000, 12, settings);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900/90 border border-purple-700/40 rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-purple-400" />
            <span>EasyBuy Installment Rules, Goods Credit &amp; Product Star Mapping</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            All changes save directly to PocketBase <span className="font-mono text-purple-300">easybuy_settings</span> and apply immediately to EasyBuy &amp; Market cards.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Defaults</span>
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={handleSave}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] hover:brightness-110 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>Save Settings</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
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

      {/* SECTION 1: DOWN PAYMENT % & DURATION PLANS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Down Payment % */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">Down Payment Percentage</h3>
          </div>
          <p className="text-xs text-slate-400">
            Default is 20%. Choose a preset or enter a custom Down Payment percentage (5% – 80%).
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            {[20, 30, 40].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => setSettings((p) => ({ ...p, downPercent: pct }))}
                className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                  settings.downPercent === pct
                    ? 'bg-[#AF2EBF] text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {pct}%
              </button>
            ))}
            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-xs text-slate-400">Custom:</span>
              <input
                type="number"
                min={5}
                max={80}
                value={settings.downPercent}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    downPercent: Math.max(5, Math.min(80, Number(e.target.value) || 20)),
                  }))
                }
                className="w-20 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white"
              />
              <span className="text-xs font-bold text-slate-300">%</span>
            </div>
          </div>

          {/* Live Calculation Preview */}
          <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-purple-800/40 space-y-1.5 text-xs">
            <p className="text-[10px] font-black uppercase tracking-wider text-purple-300">
              Live Preview (₦52,000 Product)
            </p>
            <p className="text-slate-300">
              Down ({settings.downPercent}%):{' '}
              <strong className="text-white">₦{sample2w.downPayment.toLocaleString('en-NG')}</strong> •
              Principal Balance:{' '}
              <strong className="text-white">₦{sample2w.principalBalance.toLocaleString('en-NG')}</strong>
            </p>
            <p className="text-emerald-300">
              2 Weeks ({sample2w.interestPercent}% fee):{' '}
              <strong>₦{sample2w.weeklyPayment.toLocaleString('en-NG')}/wk</strong> • 12 Weeks (
              {sample12w.interestPercent}% fee):{' '}
              <strong>₦{sample12w.weeklyPayment.toLocaleString('en-NG')}/wk</strong>
            </p>
          </div>
        </div>

        {/* EasyBuy Durations ON/OFF + Service Fee % */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-black text-white">Installment Durations &amp; Service Fee %</h3>
          </div>
          <p className="text-xs text-slate-400">
            Enable or disable each weekly plan and customize its interest / service fee percentage.
          </p>
          <div className="space-y-2">
            {settings.durations.map((d) => (
              <div
                key={d.weeks}
                className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => toggleDuration(d.weeks)}
                    className={`px-3 py-1 rounded-xl text-[11px] font-black cursor-pointer transition ${
                      d.enabled
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {d.enabled ? 'ON' : 'OFF'}
                  </button>
                  <span className="text-xs font-black text-white">{d.weeks} Weeks</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-400">Service Fee:</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={d.interestPercent}
                    onChange={(e) => updateDurationInterest(d.weeks, e.target.value)}
                    className="w-20 px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono font-bold text-amber-300"
                  />
                  <span className="text-xs font-bold text-slate-300">%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 1B: AUTO-DEDUCT WEEKLY PAYMENT (ADMIN ON/OFF TOGGLE) */}
      <div className="bg-slate-900/90 border border-emerald-700/40 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-emerald-400" />
              <span>Auto-Deduct Weekly Payment</span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                  settings.autoDeductEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                }`}
              >
                {settings.autoDeductEnabled ? 'ON' : 'OFF'}
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              {settings.autoDeductEnabled
                ? 'System automatically checks due EasyBuy accounts daily and deducts only the normal weekly payment from EasyBuy Balance (Wallet 2 ONLY). If insufficient, marks OVERDUE and notifies user — no overdue penalty is ever charged.'
                : 'Auto-Deduct is OFF. System will NOT deduct automatically; users pay manually via Monnify Bank Transfer / EasyBuy Balance.'}
            </p>
            <p className="text-[11px] font-bold text-emerald-300/90">
              Overdue Penalties: Permanently Disabled (₦0 — customers only pay the original agreed price)
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  autoDeductEnabled: !prev.autoDeductEnabled,
                }))
              }
              className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer transition ${
                settings.autoDeductEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-950/40'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              Auto-Deduct: {settings.autoDeductEnabled ? 'ON (Tap to Turn OFF)' : 'OFF (Tap to Turn ON)'}
            </button>

            <button
              type="button"
              disabled={runningAutoDeduct}
              onClick={handleRunAutoDeductNow}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-purple-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {runningAutoDeduct ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>Run Check Now</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-bold">Daily Check Schedule:</span>
            <input
              type="time"
              value={settings.autoDeductTime || '00:00'}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  autoDeductTime: e.target.value || '00:00',
                }))
              }
              className="px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-xl font-mono font-bold text-white"
            />
            <span className="text-[11px] text-slate-400">
              (Default 00:00 = Every day at 12:00 AM • Click Save Settings after toggling)
            </span>
          </div>
        </div>
      </div>

      {/* SECTION 1B-2: UNION & OVERDUE SCHEDULE — PER-MEMBER 7-DAY SCHEDULE + GRACE PERIOD */}
      <div className="bg-slate-900/90 border border-purple-700/40 rounded-3xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-400" />
              <span>Group Buy Payment &amp; Overdue Grace Period</span>
              <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-200 text-[10px] font-black">
                Grace: {settings.overdueGraceHours ?? 2}h
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Each member&apos;s payment due date &amp; time is tracked individually from their own EasyBuy approval date. After the grace period expires without payment, the Group Leader Dashboard marks that member RED with an Overdue Warning.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-purple-700/30 space-y-1.5 flex flex-col justify-center">
            <span className="text-[10px] font-black uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-purple-400" />
              <span>Weekly Due Schedule Rule</span>
            </span>
            <p className="text-xs font-black text-white">
              Weekly Due = 7 days from EasyBuy Approval Date
            </p>
            <p className="text-[10px] text-slate-400">
              Every member has their own exact Next Due Date &amp; Time based on when their EasyBuy goods order was approved.
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Grace Period (Hours)</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={72}
                step={0.5}
                value={settings.overdueGraceHours ?? 2}
                onChange={(e) => {
                  const val = Math.min(72, Math.max(0, Number(e.target.value) || 0));
                  setSettings((prev) => ({
                    ...prev,
                    overdueGraceHours: val,
                  }));
                }}
                className="w-28 px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white"
              />
              <span className="text-xs font-bold text-slate-300">hour(s)</span>
            </div>
            <p className="text-[10px] text-slate-400">
              Default: 2 hours (editable, 0–72h). After grace period passes with no payment, member is marked OVERDUE.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 1C: DURATION BY STAR MATRIX (CONTROLLED BY STAR) */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
        <div className="p-5 border-b border-slate-800">
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-amber-400" />
            <span>Duration By Star (Strict Star-Controlled Plans)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Users ONLY see durations ticked for their Star level (1 Star cannot apply at all). Unticked durations are hidden completely.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-950 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                <th className="p-3.5">Star Rating</th>
                {ALL_EASYBUY_DURATIONS.map((w) => (
                  <th key={w} className="p-3.5 text-center">
                    {w} Weeks
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              <tr className="bg-rose-950/15">
                <td className="p-3.5 font-black text-rose-300">1 Star ★</td>
                <td colSpan={ALL_EASYBUY_DURATIONS.length} className="p-3.5 text-center text-rose-300 font-bold">
                  Not Eligible — Minimum 2 Stars Required (No Durations)
                </td>
              </tr>
              {([2, 3, 4, 5] as const).map((star) => {
                const allowed = settings.durationByStar?.[star] || [4];
                return (
                  <tr key={star} className="hover:bg-slate-800/30">
                    <td className="p-3.5 font-black text-white">
                      <div className="flex items-center gap-2">
                        <span>{star} Stars</span>
                        <span className="inline-flex items-center gap-0.5">
                          {Array.from({ length: star }).map((_, idx) => (
                            <Star key={idx} className="w-3 h-3 text-[#FFD700] fill-[#FFD700]" />
                          ))}
                        </span>
                      </div>
                    </td>
                    {ALL_EASYBUY_DURATIONS.map((weeks) => {
                      const checked = allowed.includes(weeks);
                      return (
                        <td key={weeks} className="p-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleStarDuration(star, weeks)}
                            className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition ${
                              checked
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'bg-slate-800 text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            {checked ? `✓ ${weeks}w` : `${weeks}w`}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 2: STAR LIMITS TABLE */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Star className="w-4 h-4 text-[#FFD700] fill-[#FFD700]" />
              <span>Star Goods Credit Table (Personal EasyBuy &amp; Group Buy)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Each user buys goods on installment strictly according to their own Star rating.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-950 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                <th className="p-3.5">Star Level</th>
                <th className="p-3.5">Eligibility</th>
                <th className="p-3.5">Minimum Goods Value (₦)</th>
                <th className="p-3.5">Maximum Goods Credit (₦)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {settings.starLimits.map((lim) => (
                <tr key={lim.stars} className="hover:bg-slate-800/30">
                  <td className="p-3.5 font-black text-white">
                    <div className="flex items-center gap-2">
                      <span>{lim.stars} {lim.stars === 1 ? 'Star' : 'Stars'}</span>
                      <span className="inline-flex items-center gap-0.5">
                        {Array.from({ length: lim.stars }).map((_, i) => (
                          <Star key={i} className="w-3 h-3 text-[#FFD700] fill-[#FFD700]" />
                        ))}
                      </span>
                    </div>
                  </td>
                  <td className="p-3.5">
                    {lim.stars === 1 ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-black uppercase">
                        Not Eligible
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase">
                        Eligible
                      </span>
                    )}
                  </td>
                  <td className="p-3.5">
                    {lim.stars === 1 ? (
                      <span className="text-slate-500">—</span>
                    ) : (
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={lim.minAmount}
                        onChange={(e) =>
                          updateStarLimit(lim.stars as 2 | 3 | 4 | 5, 'minAmount', e.target.value)
                        }
                        className="w-32 px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl font-mono font-bold text-white"
                      />
                    )}
                  </td>
                  <td className="p-3.5">
                    {lim.stars === 1 ? (
                      <span className="text-slate-500">—</span>
                    ) : (
                      <input
                        type="number"
                        min={1000}
                        step={1000}
                        value={lim.maxAmount}
                        onChange={(e) =>
                          updateStarLimit(lim.stars as 2 | 3 | 4 | 5, 'maxAmount', e.target.value)
                        }
                        className="w-36 px-3 py-1.5 bg-slate-950 border border-slate-700 rounded-xl font-mono font-bold text-emerald-300"
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 3: PRODUCT STAR MAPPING */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Tag className="w-4 h-4 text-amber-400" />
          <div>
            <h3 className="text-sm font-black text-white">Product Star Badge Price Mapping</h3>
            <p className="text-xs text-slate-400">
              Controls the top-left Star Badge shown on every EasyBuy and Market product card.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
            <p className="text-[11px] font-black text-amber-300">⭐⭐ 2 Stars Required (Up to)</p>
            <input
              type="number"
              min={1000}
              step={1000}
              value={settings.priceStarMapping.star2Max}
              onChange={(e) => updatePriceMapping('star2Max', e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white"
            />
            <p className="text-[10px] text-slate-400">
              Price ≤ ₦{settings.priceStarMapping.star2Max.toLocaleString('en-NG')}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
            <p className="text-[11px] font-black text-amber-300">⭐⭐⭐ 3 Stars Required (Up to)</p>
            <input
              type="number"
              min={1000}
              step={1000}
              value={settings.priceStarMapping.star3Max}
              onChange={(e) => updatePriceMapping('star3Max', e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white"
            />
            <p className="text-[10px] text-slate-400">
              ₦{(settings.priceStarMapping.star2Max + 1).toLocaleString('en-NG')} – ₦
              {settings.priceStarMapping.star3Max.toLocaleString('en-NG')}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
            <p className="text-[11px] font-black text-amber-300">⭐⭐⭐⭐ 4 Stars Required (Up to)</p>
            <input
              type="number"
              min={1000}
              step={5000}
              value={settings.priceStarMapping.star4Max}
              onChange={(e) => updatePriceMapping('star4Max', e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white"
            />
            <p className="text-[10px] text-slate-400">
              ₦{(settings.priceStarMapping.star3Max + 1).toLocaleString('en-NG')} – ₦
              {settings.priceStarMapping.star4Max.toLocaleString('en-NG')}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1.5">
            <p className="text-[11px] font-black text-amber-300">⭐⭐⭐⭐⭐ 5 Stars Required (Up to)</p>
            <input
              type="number"
              min={1000}
              step={10000}
              value={settings.priceStarMapping.star5Max}
              onChange={(e) => updatePriceMapping('star5Max', e.target.value)}
              className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs font-mono font-bold text-white"
            />
            <p className="text-[10px] text-slate-400">
              Above ₦{settings.priceStarMapping.star5Max.toLocaleString('en-NG')} = 5 Stars + Admin Approval
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
