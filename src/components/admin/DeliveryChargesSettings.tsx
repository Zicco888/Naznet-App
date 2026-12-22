import React, { useCallback, useEffect, useState } from 'react';
import {
  Truck,
  Save,
  RotateCcw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Wallet,
  RefreshCw,
  Receipt,
  Lock,
} from 'lucide-react';
import {
  DEFAULT_DELIVERY_CHARGE_RATES,
  DELIVERY_RATE_FIELDS,
  DeliveryChargeRates,
  DeliveryRateKey,
  NAZNET_EARNINGS_UPDATED_EVENT,
  NaznetDeliveryEarning,
  cloneDefaultDeliveryRates,
  fetchDeliveryChargeRatesFromPocketBase,
  fetchNaznetDeliveryEarnings,
  getCachedDeliveryChargeRates,
  saveDeliveryChargeRatesToPocketBase,
} from '../../lib/deliverySettings';

interface DeliveryChargesSettingsProps {
  onNotify?: (msg: string) => void;
  canEditPrices?: boolean;
}

export const DeliveryChargesSettings: React.FC<DeliveryChargesSettingsProps> = ({
  onNotify,
  canEditPrices = true,
}) => {
  const [rates, setRates] = useState<DeliveryChargeRates>(() => getCachedDeliveryChargeRates());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const [earnings, setEarnings] = useState<NaznetDeliveryEarning[]>([]);
  const [totalDeliveryEarnings, setTotalDeliveryEarnings] = useState(0);
  const [isLoadingEarnings, setIsLoadingEarnings] = useState(true);

  const loadEarnings = useCallback(async () => {
    setIsLoadingEarnings(true);
    try {
      const res = await fetchNaznetDeliveryEarnings();
      setEarnings(res.earnings);
      setTotalDeliveryEarnings(res.totalDeliveryEarnings);
    } finally {
      setIsLoadingEarnings(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      const res = await fetchDeliveryChargeRatesFromPocketBase();
      if (!active) return;
      setRates(res.rates);
      setIsLoading(false);
    };
    load();
    loadEarnings();

    const onUpdated = () => {
      loadEarnings();
    };
    window.addEventListener(NAZNET_EARNINGS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(NAZNET_EARNINGS_UPDATED_EVENT, onUpdated);
    };
  }, [loadEarnings]);

  const handleFieldChange = (
    key: DeliveryRateKey,
    tier: 'inState' | 'nationwide',
    rawVal: string
  ) => {
    const cleaned = rawVal.replace(/[^\d]/g, '');
    const numeric = cleaned === '' ? 0 : Math.max(0, Number(cleaned));
    setRates((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        [tier]: numeric,
      },
    }));
  };

  const handleResetDefaults = () => {
    setRates(cloneDefaultDeliveryRates());
    setStatusBanner({
      ok: true,
      text: 'Reset table to default In State & Nationwide delivery charges. Click "Save Delivery Charges" to apply.',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPrices) {
      setStatusBanner({
        ok: false,
        text: 'Access Denied: Only Super Admin can change Naznet Delivery charge prices.',
      });
      return;
    }
    if (isSaving) return;
    setIsSaving(true);
    setStatusBanner(null);

    const res = await saveDeliveryChargeRatesToPocketBase(rates);
    setIsSaving(false);

    if (res.success) {
      setRates(res.rates);
      const msg = res.savedToPocketBase
        ? 'Delivery Charges Settings saved to PocketBase and applied live across Create Invoice & Cart.'
        : 'Delivery Charges Settings saved and applied live across Create Invoice & Cart.';
      setStatusBanner({ ok: true, text: msg });
      onNotify?.('Delivery Charges Settings updated ✓');
    } else {
      setStatusBanner({
        ok: false,
        text: res.error || 'Could not save Delivery Charges Settings.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* NAZNET ADMIN WALLET: TOTAL DELIVERY EARNINGS */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                Naznet Delivery Earnings (Admin Wallet)
              </h2>
              <p className="text-xs text-slate-400">
                Delivery fees collected automatically from Naznet Delivery orders. Shops only receive item subtotals.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isLoadingEarnings}
            onClick={loadEarnings}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingEarnings ? 'animate-spin' : ''}`} />
            <span>Refresh Earnings</span>
          </button>
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="bg-gradient-to-br from-emerald-950/70 to-slate-950 border border-emerald-500/30 rounded-2xl p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 block">
              Total Delivery Earnings
            </span>
            <p className="text-2xl font-black text-white mt-1 tabular-nums">
              ₦{totalDeliveryEarnings.toLocaleString('en-NG')}
            </p>
            <span className="text-[10.5px] text-emerald-400/90 font-semibold block mt-0.5">
              Credited directly to Naznet Admin Wallet
            </span>
          </div>

          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Naznet Delivery Orders
            </span>
            <p className="text-2xl font-black text-white mt-1 tabular-nums">
              {earnings.length.toLocaleString('en-NG')}
            </p>
            <span className="text-[10.5px] text-slate-400 font-semibold block mt-0.5">
              Option 1 paid deliveries
            </span>
          </div>

          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Latest Delivery Fee
            </span>
            <p className="text-2xl font-black text-purple-300 mt-1 tabular-nums">
              ₦{(earnings[0]?.deliveryFee || 0).toLocaleString('en-NG')}
            </p>
            <span className="text-[10.5px] text-slate-400 font-semibold block mt-0.5 truncate">
              {earnings[0]?.order ? `Order ${earnings[0].order}` : 'No delivery fees yet'}
            </span>
          </div>
        </div>

        {/* Collected Delivery Fees List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-[#AF2EBF]" />
              <span>Delivery Fees Collected ({earnings.length})</span>
            </h3>
          </div>

          {isLoadingEarnings ? (
            <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              <span>Loading delivery earnings from PocketBase...</span>
            </div>
          ) : earnings.length === 0 ? (
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-6 text-center space-y-1">
              <Truck className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-xs font-bold text-slate-300">No Naznet Delivery fees collected yet</p>
              <p className="text-[11px] text-slate-500">
                When customers pay for Option 1 (Naznet Delivery), delivery fees appear here automatically.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400 font-black">
                  <tr>
                    <th className="py-2.5 px-3">Order</th>
                    <th className="py-2.5 px-3">Shop</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3 text-right">Items (Shop)</th>
                    <th className="py-2.5 px-3 text-right">Delivery (Naznet)</th>
                    <th className="py-2.5 px-3 text-right">Total Paid</th>
                    <th className="py-2.5 px-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-900/40">
                  {earnings.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-2.5 px-3 font-mono font-bold text-purple-300 whitespace-nowrap">
                        {row.order || row.id.slice(0, 8)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-white max-w-[160px] truncate">
                        {row.shopName || row.shop || 'Naznet Shop'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300 max-w-[140px] truncate">
                        {row.customerName || row.customer || 'Customer'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-300 tabular-nums whitespace-nowrap">
                        ₦{Number(row.itemsSubtotal || 0).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-emerald-400 tabular-nums whitespace-nowrap">
                        +₦{Number(row.deliveryFee || 0).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-white tabular-nums whitespace-nowrap">
                        ₦{Number(row.totalPaid || 0).toLocaleString('en-NG')}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(row.created).toLocaleString('en-NG', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* DELIVERY CHARGES CONFIGURATION (IN STATE vs NATIONWIDE TABLE) */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center text-[#AF2EBF] shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                Delivery Charges Settings (In State &amp; Nationwide)
              </h2>
              <p className="text-xs text-slate-400">
                Set In State and Nationwide per-item Naznet Delivery charges for every Product Type. Invoices and Cart checkout read directly from these settings.
              </p>
            </div>
          </div>

          {canEditPrices ? (
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-amber-950/50 border border-amber-500/30 text-amber-300 text-[11px] font-bold flex items-center gap-1.5 self-start sm:self-auto">
              <Lock className="w-3.5 h-3.5" />
              <span>Read-Only (Super Admin Only)</span>
            </span>
          )}
        </div>

        {statusBanner && (
          <div
            className={`mt-4 p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
              statusBanner.ok
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
            }`}
          >
            {statusBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusBanner.text}</span>
          </div>
        )}

        {isLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
            <span>Loading Delivery Charges Settings...</span>
          </div>
        ) : (
          <form onSubmit={handleSave} className="mt-5 space-y-5">
            <div className="overflow-x-auto rounded-2xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-[10.5px] uppercase tracking-wider text-slate-400 font-black">
                  <tr>
                    <th className="py-3 px-4">Product Type</th>
                    <th className="py-3 px-4">In State Price (₦)</th>
                    <th className="py-3 px-4">Nationwide Price (₦)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-900/40">
                  {DELIVERY_RATE_FIELDS.map((field) => {
                    const rowRate = rates[field.key] || DEFAULT_DELIVERY_CHARGE_RATES[field.key];
                    const defRate = DEFAULT_DELIVERY_CHARGE_RATES[field.key];
                    return (
                      <tr key={field.key} className="hover:bg-slate-800/35 transition">
                        <td className="py-3 px-4 align-middle min-w-[180px]">
                          <div className="font-black text-white text-xs sm:text-sm">
                            {field.label}
                          </div>
                          <div className="text-[10.5px] text-slate-400 mt-0.5">
                            {field.helper}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-middle min-w-[155px]">
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-emerald-400">
                              ₦
                            </span>
                            <input
                              id={`delivery-rate-${field.key}-instate`}
                              aria-label={`${field.label} In State Price`}
                              type="number"
                              min={0}
                              step={50}
                              disabled={!canEditPrices}
                              value={rowRate.inState}
                              onChange={(e) =>
                                handleFieldChange(field.key, 'inState', e.target.value)
                              }
                              className="w-full pl-7 pr-3 py-2 bg-slate-950 border border-slate-700 focus:border-emerald-400 rounded-xl text-sm font-black text-white focus:outline-none tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                            />
                          </div>
                          <span className="text-[10px] text-slate-500 block mt-1">
                            Default: ₦{defRate.inState.toLocaleString('en-NG')}
                          </span>
                        </td>

                        <td className="py-3 px-4 align-middle min-w-[155px]">
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-black text-purple-300">
                              ₦
                            </span>
                            <input
                              id={`delivery-rate-${field.key}-nationwide`}
                              aria-label={`${field.label} Nationwide Price`}
                              type="number"
                              min={0}
                              step={50}
                              disabled={!canEditPrices}
                              value={rowRate.nationwide}
                              onChange={(e) =>
                                handleFieldChange(field.key, 'nationwide', e.target.value)
                              }
                              className="w-full pl-7 pr-3 py-2 bg-slate-950 border border-slate-700 focus:border-[#AF2EBF] rounded-xl text-sm font-black text-white focus:outline-none tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                            />
                          </div>
                          <span className="text-[10px] text-slate-500 block mt-1">
                            Default: ₦{defRate.nationwide.toLocaleString('en-NG')}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="bg-purple-950/30 border border-purple-700/40 rounded-2xl p-3.5 text-xs text-purple-200 space-y-1.5">
              <p className="font-black text-white">Live Invoice Preview:</p>
              <p>
                <span className="text-emerald-300 font-bold">Same State (In State):</span> 1 × Phone Piece ={' '}
                <strong className="text-white">
                  Delivery (In State): ₦{rates.phonePiece.inState.toLocaleString('en-NG')}
                </strong>
                {' • '}2 × Bag 50kg ={' '}
                <strong className="text-white">
                  ₦{(2 * rates.bag50kg.inState).toLocaleString('en-NG')}
                </strong>
              </p>
              <p>
                <span className="text-purple-300 font-bold">Different State (Nationwide):</span> 1 × Phone Piece ={' '}
                <strong className="text-white">
                  Delivery (Nationwide): ₦{rates.phonePiece.nationwide.toLocaleString('en-NG')}
                </strong>
                {' • '}2 × Bag 50kg ={' '}
                <strong className="text-white">
                  ₦{(2 * rates.bag50kg.nationwide).toLocaleString('en-NG')}
                </strong>
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {canEditPrices ? (
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] hover:brightness-110 text-white text-xs font-black flex items-center gap-2 shadow-lg cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Save Delivery Charges</span>
                    </>
                  )}
                </button>
              ) : (
                <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Only Super Admin can change delivery prices.</span>
                </span>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
