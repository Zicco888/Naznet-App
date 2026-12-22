import React, { useEffect, useState } from 'react';
import {
  Percent,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Power,
  Calculator,
  Users,
} from 'lucide-react';
import {
  StaffReferralConfig,
  DEFAULT_STAFF_REFERRAL_CONFIG,
  fetchStaffReferralConfig,
  saveStaffReferralConfig,
  computeStaffCommissionSplit,
} from '../../lib/staffCommissions';

const PER_ROLE_ROWS: Array<{ key: string; label: string; sampleCode: string }> = [
  { key: 'market_manager', label: 'Market Manager', sampleCode: 'NZN-MKT-5001' },
  { key: 'branch_manager', label: 'Branch Manager', sampleCode: 'NZN-BRM-2001' },
  { key: 'rider', label: 'Rider', sampleCode: 'NZN-DLV-8812' },
  { key: 'support_agent', label: 'Support Agent', sampleCode: 'NZN-SUP-4001' },
  { key: 'delivery_manager', label: 'Delivery Manager', sampleCode: 'NZN-DLV-MGR-3001' },
  { key: 'finance_officer', label: 'Finance Officer', sampleCode: 'NZN-FIN-6001' },
  { key: 'inventory_manager', label: 'Inventory Manager', sampleCode: 'NZN-INV-7001' },
  { key: 'verification_officer', label: 'Verification Officer', sampleCode: 'NZN-VER-8001' },
  { key: 'others', label: 'Others (Fallback Override)', sampleCode: 'Any other role' },
];

export const StaffReferralSettingsPanel: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<StaffReferralConfig>(DEFAULT_STAFF_REFERRAL_CONFIG);
  const [enabled, setEnabled] = useState(true);
  const [globalPercent, setGlobalPercent] = useState<string>('20');
  const [perRoleInputs, setPerRoleInputs] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadConfig = async () => {
    setLoading(true);
    const data = await fetchStaffReferralConfig();
    setConfig(data);
    setEnabled(data.staffReferralEnabled);
    setGlobalPercent(String(data.staffReferralPercent ?? 20));
    const map: Record<string, string> = {};
    for (const row of PER_ROLE_ROWS) {
      const val = data.perRolePercent?.[row.key];
      map[row.key] = typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
    }
    setPerRoleInputs(map);
    setLoading(false);
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const parsedGlobal = Math.min(100, Math.max(0, Number(globalPercent) || 0));
  const exampleFee = 300;
  const exampleSplit = computeStaffCommissionSplit(exampleFee, 'market_manager', {
    staffReferralEnabled: enabled,
    staffReferralPercent: parsedGlobal,
    perRolePercent: {},
  });

  const handleSave = async () => {
    setToast(null);
    const numGlobal = Number(globalPercent);
    if (!Number.isFinite(numGlobal) || numGlobal < 0 || numGlobal > 100) {
      setToast({ type: 'error', text: 'Global Staff Referral % must be between 0 and 100.' });
      return;
    }

    const cleanPerRole: Record<string, number> = {};
    for (const row of PER_ROLE_ROWS) {
      const raw = (perRoleInputs[row.key] || '').trim();
      if (!raw) continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        setToast({ type: 'error', text: `${row.label} % must be between 0 and 100.` });
        return;
      }
      cleanPerRole[row.key] = num;
    }

    setSaving(true);
    const res = await saveStaffReferralConfig({
      staffReferralEnabled: enabled,
      staffReferralPercent: numGlobal,
      perRolePercent: cleanPerRole,
    });
    setSaving(false);

    if (!res.success) {
      setToast({ type: 'error', text: res.error || 'Failed to save Staff Referral settings.' });
      return;
    }
    if (res.config) setConfig(res.config);
    setToast({
      type: 'success',
      text: `Saved! Staff Referral is ${enabled ? 'ON' : 'OFF'} at ${numGlobal}% global commission.`,
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#1A0D2E] via-[#2B1250] to-[#1A0D2E] border border-purple-500/30 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-purple-600/30 border border-purple-400/40 flex items-center justify-center">
            <Percent className="w-5 h-5 text-purple-200" />
          </div>
          <div>
            <h2 className="text-lg font-black text-white">Staff Referral Percentage</h2>
            <p className="text-xs text-purple-200/80">
              Automatic staff commission paid from Naznet Charges Fee whenever an invited vendor completes an Escrow order.
            </p>
          </div>
        </div>
        <button
          onClick={loadConfig}
          disabled={loading}
          className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2 border ${
            toast.type === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Main Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Enable Toggle + Global % */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Power className="w-4 h-4 text-emerald-400" />
                Enable Staff Referral
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                When ON, staff automatically receive their share from Naznet Seller Fee on Escrow release.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEnabled((prev) => !prev)}
              className={`relative w-14 h-8 rounded-full transition-colors cursor-pointer shrink-0 ${
                enabled ? 'bg-emerald-500' : 'bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow transition-transform ${
                  enabled ? 'left-7' : 'left-1'
                }`}
              />
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-200 mb-1.5">
              Global Staff Referral % <span className="text-slate-400 font-normal">(Default: 20%)</span>
            </label>
            <div className="relative">
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={globalPercent}
                onChange={(e) => setGlobalPercent(e.target.value)}
                className="w-full px-4 py-3 pr-12 rounded-xl bg-slate-950 border border-slate-700 text-lg font-black text-white focus:outline-none focus:border-purple-500"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-base font-black text-purple-300">
                %
              </span>
            </div>
            <div className="flex flex-wrap gap-2 mt-2.5">
              {[10, 15, 20, 25, 30, 40].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setGlobalPercent(String(preset))}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    Number(globalPercent) === preset
                      ? 'bg-purple-600 text-white border-purple-400'
                      : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                  }`}
                >
                  {preset}%
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Live Example Box */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2 mb-2">
              <Calculator className="w-4 h-4 text-amber-400" />
              Live Commission Split Preview
            </h3>
            <div className="bg-purple-950/50 border border-purple-500/30 rounded-xl p-4 text-xs text-purple-100 leading-relaxed">
              {enabled ? (
                <>
                  If Naznet Charges Fee is <span className="font-black text-white">₦{exampleFee.toLocaleString()}</span>, and Staff % is{' '}
                  <span className="font-black text-amber-300">{parsedGlobal}%</span>, Staff gets{' '}
                  <span className="font-black text-emerald-300">₦{exampleSplit.staffCommission.toLocaleString()}</span>, Naznet keeps{' '}
                  <span className="font-black text-sky-300">₦{exampleSplit.naznetProfit.toLocaleString()}</span>.
                </>
              ) : (
                <>
                  Staff Referral is currently <span className="font-black text-rose-300">OFF</span>. Naznet keeps the full{' '}
                  <span className="font-black text-white">₦{exampleFee.toLocaleString()}</span> fee.
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-center">
              <p className="text-[10px] font-bold text-slate-400 uppercase">Naznet Fee</p>
              <p className="text-base font-black text-white mt-0.5">₦{exampleFee}</p>
            </div>
            <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-3 text-center">
              <p className="text-[10px] font-bold text-emerald-300 uppercase">Staff Gets</p>
              <p className="text-base font-black text-emerald-300 mt-0.5">
                ₦{exampleSplit.staffCommission.toLocaleString()}
              </p>
            </div>
            <div className="bg-sky-950/40 border border-sky-500/30 rounded-xl p-3 text-center">
              <p className="text-[10px] font-bold text-sky-300 uppercase">Naznet Keeps</p>
              <p className="text-base font-black text-sky-300 mt-0.5">
                ₦{exampleSplit.naznetProfit.toLocaleString()}
              </p>
            </div>
          </div>

          <p className="text-[10px] text-slate-500">
            Last updated by <span className="text-slate-300 font-semibold">{config.updatedBy || 'System'}</span>
            {config.updated ? ` • ${new Date(config.updated).toLocaleString()}` : ''}
          </p>
        </div>
      </div>

      {/* Per-Role Optional Overrides */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-400" />
              Per-Role Percentage Overrides (Optional)
            </h3>
            <p className="text-[11px] text-slate-400">
              Leave blank to use Global Staff Referral % ({parsedGlobal}%). Set a custom % for specific roles if needed.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const cleared: Record<string, string> = {};
              for (const r of PER_ROLE_ROWS) cleared[r.key] = '';
              setPerRoleInputs(cleared);
            }}
            className="text-[11px] font-bold text-slate-400 hover:text-white underline cursor-pointer"
          >
            Clear all overrides
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {PER_ROLE_ROWS.map((row) => {
            const rawVal = perRoleInputs[row.key] || '';
            const effPct = rawVal.trim() !== '' ? Number(rawVal) || 0 : parsedGlobal;
            const roleCut = Math.round(((300 * effPct) / 100) * 100) / 100;
            return (
              <div
                key={row.key}
                className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-white">{row.label}</p>
                    <p className="text-[10px] font-mono text-slate-500">{row.sampleCode}</p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-400">
                    ₦{roleCut} / ₦300
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    placeholder={`Default (${parsedGlobal}%)`}
                    value={rawVal}
                    onChange={(e) =>
                      setPerRoleInputs((prev) => ({ ...prev, [row.key]: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 pr-8 rounded-lg bg-slate-900 border border-slate-700 text-xs font-bold text-white placeholder:text-slate-500 focus:outline-none focus:border-purple-500"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                    %
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9722a5] disabled:opacity-60 text-white text-xs font-black flex items-center gap-2 shadow-lg shadow-purple-900/30 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Settings...' : 'Save Staff Referral Settings'}
          </button>
        </div>
      </div>
    </div>
  );
};
