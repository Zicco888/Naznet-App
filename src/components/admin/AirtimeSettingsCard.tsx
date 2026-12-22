import React, { useEffect, useState } from 'react';
import { PhoneCall, Save, Loader2, ToggleLeft, ToggleRight, Percent } from 'lucide-react';
import {
  AirtimeNetworkRateMap,
  DEFAULT_AIRTIME_DISCOUNT_SETTINGS,
  adminFetchAirtimeDiscountSettings,
  adminSaveAirtimeDiscountSettings,
  calculateAirtimePricing,
} from '../../lib/plusOneData';

interface AirtimeSettingsCardProps {
  canEdit?: boolean;
  showToast?: (msg: string) => void;
}

const AIRTIME_NETWORKS: Array<{
  key: keyof AirtimeNetworkRateMap;
  label: string;
  badgeBg: string;
  badgeText: string;
}> = [
  { key: 'MTN', label: 'MTN', badgeBg: 'bg-[#FFCC00]', badgeText: 'text-slate-950' },
  { key: 'Airtel', label: 'Airtel', badgeBg: 'bg-[#E11D48]', badgeText: 'text-white' },
  { key: 'Glo', label: 'Glo', badgeBg: 'bg-[#16A34A]', badgeText: 'text-white' },
  { key: '9mobile', label: '9mobile', badgeBg: 'bg-[#065F46]', badgeText: 'text-white' },
];

export const AirtimeSettingsCard: React.FC<AirtimeSettingsCardProps> = ({
  canEdit = true,
  showToast,
}) => {
  const [discounts, setDiscounts] = useState<AirtimeNetworkRateMap>({
    ...DEFAULT_AIRTIME_DISCOUNT_SETTINGS.discounts,
  });
  const [providerDiscounts, setProviderDiscounts] = useState<AirtimeNetworkRateMap>({
    ...(DEFAULT_AIRTIME_DISCOUNT_SETTINGS.providerDiscounts || {
      MTN: 3,
      Airtel: 3,
      Glo: 3,
      '9mobile': 3,
    }),
  });
  const [showDiscountToCustomer, setShowDiscountToCustomer] = useState(true);
  const [updatedBy, setUpdatedBy] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    adminFetchAirtimeDiscountSettings().then((res) => {
      if (!active) return;
      if (res.success && res.settings) {
        setDiscounts({ ...res.settings.discounts });
        if (res.settings.providerDiscounts) {
          setProviderDiscounts({ ...res.settings.providerDiscounts });
        }
        setShowDiscountToCustomer(res.settings.showDiscountToCustomer !== false);
        setUpdatedBy(res.settings.updatedBy);
      }
      setIsLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleDiscountChange = (net: keyof AirtimeNetworkRateMap, value: string) => {
    const parsed = value === '' ? 0 : parseFloat(value);
    const safe = Number.isFinite(parsed) ? Math.min(20, Math.max(0, parsed)) : 0;
    setDiscounts((prev) => ({ ...prev, [net]: safe }));
  };

  const handleProviderDiscountChange = (net: keyof AirtimeNetworkRateMap, value: string) => {
    const parsed = value === '' ? 0 : parseFloat(value);
    const safe = Number.isFinite(parsed) ? Math.min(25, Math.max(0, parsed)) : 0;
    setProviderDiscounts((prev) => ({ ...prev, [net]: safe }));
  };

  const handleSave = async () => {
    if (!canEdit || isSaving) return;
    setIsSaving(true);
    try {
      const res = await adminSaveAirtimeDiscountSettings({
        discounts,
        providerDiscounts,
        showDiscountToCustomer,
      });
      if (res.success && res.settings) {
        setDiscounts({ ...res.settings.discounts });
        if (res.settings.providerDiscounts) {
          setProviderDiscounts({ ...res.settings.providerDiscounts });
        }
        setShowDiscountToCustomer(res.settings.showDiscountToCustomer !== false);
        setUpdatedBy(res.settings.updatedBy);
        showToast?.('Airtime discount settings saved.');
      } else {
        showToast?.(res.message || 'Failed to save airtime settings.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-slate-950/75 border border-slate-800 rounded-2xl p-4 space-y-3.5 relative z-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <PhoneCall className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-1.5">
              <span>Airtime Settings — Discount % per Network</span>
              {updatedBy && (
                <span className="text-[10px] font-medium normal-case text-slate-400">
                  (Updated by {updatedBy})
                </span>
              )}
            </h4>
            <p className="text-[11px] text-slate-400">
              Set customer airtime discount % per network. Wallet deducts discounted price while PlusOneData delivers full airtime value.
            </p>
          </div>
        </div>

        {/* Global Toggle: Show Discount to Customer */}
        <button
          type="button"
          disabled={!canEdit || isLoading}
          onClick={() => setShowDiscountToCustomer((prev) => !prev)}
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
            showDiscountToCustomer
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
              : 'bg-slate-900 border-slate-700 text-slate-400'
          }`}
        >
          <span>Show Discount to Customer:</span>
          <span className={showDiscountToCustomer ? 'text-emerald-400 font-black' : 'text-rose-400 font-black'}>
            {showDiscountToCustomer ? 'ON' : 'OFF'}
          </span>
          {showDiscountToCustomer ? (
            <ToggleRight className="w-5 h-5 text-emerald-400" />
          ) : (
            <ToggleLeft className="w-5 h-5 text-slate-500" />
          )}
        </button>
      </div>

      {/* Discount % Table per Network */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-slate-900/60">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
            <tr>
              <th className="py-2.5 px-3">Network</th>
              <th className="py-2.5 px-3">Customer Discount %</th>
              <th className="py-2.5 px-3">Provider Cost (% off PlusOneData)</th>
              <th className="py-2.5 px-3">Live ₦500 Preview</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {AIRTIME_NETWORKS.map((net) => {
              const custPct = discounts[net.key] ?? 2;
              const provPct = providerDiscounts[net.key] ?? 3;
              const preview500 = calculateAirtimePricing(500, custPct);
              const providerCost500 = Math.round(500 - (500 * provPct) / 100);
              const profit500 = preview500.youPay - providerCost500;

              return (
                <tr key={net.key} className="hover:bg-slate-800/30 transition">
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-black ${net.badgeBg} ${net.badgeText}`}
                      >
                        {net.label}
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={20}
                        disabled={!canEdit || isLoading}
                        value={custPct}
                        onChange={(e) => handleDiscountChange(net.key, e.target.value)}
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-mono font-bold text-xs focus:outline-none focus:border-emerald-400 disabled:opacity-60"
                      />
                      <span className="text-slate-400 font-bold flex items-center gap-0.5">
                        <Percent className="w-3 h-3" />
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="inline-flex items-center gap-2 flex-wrap">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={25}
                        disabled={!canEdit || isLoading}
                        value={provPct}
                        onChange={(e) => handleProviderDiscountChange(net.key, e.target.value)}
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 font-mono font-bold text-xs focus:outline-none focus:border-purple-400 disabled:opacity-60"
                      />
                      <span className="text-[11px] text-slate-400">
                        % off from PlusOneData
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="text-slate-300">
                        Pays <strong className="text-white">₦{preview500.youPay}</strong>
                      </span>
                      <span className="text-slate-400">
                        Cost <strong className="text-slate-200">₦{providerCost500}</strong>
                      </span>
                      <span
                        className={`font-black ${
                          profit500 > 0
                            ? 'text-emerald-400'
                            : profit500 === 0
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        Profit {profit500 >= 0 ? `₦${profit500}` : `-₦${Math.abs(profit500)}`}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[10px] text-slate-400">
          Formula: <span className="font-mono text-slate-300">YouPay = round(Amount - Amount × Discount% / 100)</span> • Min ₦50, Max ₦50,000.
        </p>
        <button
          type="button"
          disabled={!canEdit || isSaving || isLoading}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-sm transition cursor-pointer disabled:opacity-50"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Saving Settings...</span>
            </>
          ) : (
            <>
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
