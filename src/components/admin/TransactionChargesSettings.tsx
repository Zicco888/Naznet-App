import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Percent,
  Save,
  RotateCcw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Wallet,
  RefreshCw,
  Receipt,
  Lock,
  Plus,
  Trash2,
  Calculator,
} from 'lucide-react';
import {
  SellerFeeTier,
  TransactionChargeEarningRow,
  TransactionChargeSettings,
  calculateSellerFee,
  cloneDefaultTransactionChargeSettings,
  fetchTransactionChargeEarnings,
  fetchTransactionChargeSettings,
  getCachedTransactionChargeSettings,
  saveTransactionChargeSettings,
} from '../../lib/transactionCharges';

interface TransactionChargesSettingsProps {
  onNotify?: (msg: string) => void;
  canEditPrices?: boolean;
}

export const TransactionChargesSettings: React.FC<TransactionChargesSettingsProps> = ({
  onNotify,
  canEditPrices = true,
}) => {
  const [settings, setSettings] = useState<TransactionChargeSettings>(() =>
    getCachedTransactionChargeSettings()
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Live preview simulator (defaults to ₦315,000 example)
  const [simSubtotalInput, setSimSubtotalInput] = useState('315000');

  // Earnings summary
  const [earningsRows, setEarningsRows] = useState<TransactionChargeEarningRow[]>([]);
  const [totalBuyerFees, setTotalBuyerFees] = useState(0);
  const [totalSellerFees, setTotalSellerFees] = useState(0);
  const [totalChargeEarnings, setTotalChargeEarnings] = useState(0);
  const [isLoadingEarnings, setIsLoadingEarnings] = useState(true);

  const loadEarnings = useCallback(async () => {
    setIsLoadingEarnings(true);
    try {
      const res = await fetchTransactionChargeEarnings();
      setEarningsRows(res.rows);
      setTotalBuyerFees(res.totalBuyerFees);
      setTotalSellerFees(res.totalSellerFees);
      setTotalChargeEarnings(res.totalNaznetChargeEarnings);
    } finally {
      setIsLoadingEarnings(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      const res = await fetchTransactionChargeSettings();
      if (!active) return;
      setSettings(res.settings);
      setIsLoading(false);
    };
    load();
    loadEarnings();

    const handleOrdersUpdated = () => {
      loadEarnings();
    };
    window.addEventListener('naznet_market_orders_updated', handleOrdersUpdated);
    return () => {
      active = false;
      window.removeEventListener('naznet_market_orders_updated', handleOrdersUpdated);
    };
  }, [loadEarnings]);

  const handleBuyerFeeChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d]/g, '');
    const numeric = cleaned === '' ? 0 : Math.max(0, Number(cleaned));
    setSettings((prev) => ({
      ...prev,
      buyerFee: numeric,
    }));
  };

  const handleTierChange = (
    tierId: string,
    field: 'min' | 'max' | 'fee',
    raw: string
  ) => {
    const cleaned = raw.replace(/[^\d]/g, '');
    const numeric = cleaned === '' ? 0 : Math.max(0, Number(cleaned));
    setSettings((prev) => ({
      ...prev,
      sellerTiers: prev.sellerTiers.map((t) =>
        t.id === tierId ? { ...t, [field]: numeric } : t
      ),
    }));
  };

  const handleAddTier = () => {
    setSettings((prev) => {
      const sorted = [...prev.sellerTiers].sort((a, b) => a.max - b.max);
      const last = sorted[sorted.length - 1];
      const nextMin = last ? last.max + 1 : 1000;
      const nextMax = nextMin + 500000;
      const nextFee = last ? last.fee + 100 : 100;
      const newTier: SellerFeeTier = {
        id: `tier_${Date.now()}`,
        min: nextMin,
        max: nextMax,
        fee: nextFee,
      };
      return {
        ...prev,
        sellerTiers: [...prev.sellerTiers, newTier],
      };
    });
  };

  const handleRemoveTier = (tierId: string) => {
    setSettings((prev) => {
      if (prev.sellerTiers.length <= 1) return prev;
      return {
        ...prev,
        sellerTiers: prev.sellerTiers.filter((t) => t.id !== tierId),
      };
    });
  };

  const handleResetDefaults = () => {
    setSettings(cloneDefaultTransactionChargeSettings());
    setStatusBanner({
      ok: true,
      text: 'Reset Buyer Fee (₦50) and Seller Fee Tiers to default amounts. Click "Save Transaction Charges" to apply.',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditPrices) {
      setStatusBanner({
        ok: false,
        text: 'Access Denied: Only Super Admin can change Transaction Charges Settings.',
      });
      return;
    }
    if (isSaving) return;
    setIsSaving(true);
    setStatusBanner(null);

    const res = await saveTransactionChargeSettings(settings);
    setIsSaving(false);

    if (res.success) {
      setSettings(res.settings);
      setStatusBanner({
        ok: true,
        text: 'Transaction Charges Settings saved and applied instantly to Cart, Create Invoice, and Escrow Claim!',
      });
      onNotify?.('Transaction Charges Settings saved ✓');
    } else {
      setStatusBanner({
        ok: false,
        text: res.error || 'Could not save Transaction Charges Settings.',
      });
    }
  };

  const simSubtotal = Math.max(0, Number(simSubtotalInput.replace(/[^\d]/g, '')) || 0);
  const simCalc = useMemo(
    () => calculateSellerFee(simSubtotal, settings),
    [simSubtotal, settings]
  );

  return (
    <div className="space-y-6">
      {/* NAZNET TRANSACTION CHARGES EARNINGS SUMMARY */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-300 shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                Naznet Transaction Charges Earnings
              </h2>
              <p className="text-xs text-slate-400">
                Buyer service fees (collected at checkout) + Seller tiered charges (deducted when seller claims escrow).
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
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="bg-gradient-to-br from-purple-950/70 to-slate-950 border border-purple-500/30 rounded-2xl p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-300 block">
              Total Naznet Charge Earnings
            </span>
            <p className="text-2xl font-black text-white mt-1 tabular-nums">
              ₦{totalChargeEarnings.toLocaleString('en-NG')}
            </p>
            <span className="text-[10.5px] text-purple-300/90 font-semibold block mt-0.5">
              Buyer Fees + Seller Fees Combined
            </span>
          </div>

          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Buyer Fees Collected
            </span>
            <p className="text-2xl font-black text-emerald-400 mt-1 tabular-nums">
              ₦{totalBuyerFees.toLocaleString('en-NG')}
            </p>
            <span className="text-[10.5px] text-slate-400 font-semibold block mt-0.5">
              Per Invoice / Per Cart
            </span>
          </div>

          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
              Seller Fees Deducted on Claim
            </span>
            <p className="text-2xl font-black text-amber-300 mt-1 tabular-nums">
              ₦{totalSellerFees.toLocaleString('en-NG')}
            </p>
            <span className="text-[10.5px] text-slate-400 font-semibold block mt-0.5">
              Tiered charge on released orders
            </span>
          </div>
        </div>
      </div>

      {/* EDITABLE TRANSACTION CHARGES SETTINGS FORM */}
      <form
        onSubmit={handleSave}
        className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center text-[#d870e6] shrink-0">
              <Percent className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white">
                Transaction Charges Settings
              </h2>
              <p className="text-xs text-slate-400">
                Configure Buyer Service Fee and Seller Claim Fee Tiers. Changes apply instantly to new orders and claims.
              </p>
            </div>
          </div>

          {canEditPrices && (
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          )}
        </div>

        {!canEditPrices && (
          <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs font-bold flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-amber-400" />
            <span>Read-Only Mode: Only Super Admin can edit Naznet Transaction Charges.</span>
          </div>
        )}

        {statusBanner && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
              statusBanner.ok
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
            }`}
          >
            {statusBanner.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            )}
            <span>{statusBanner.text}</span>
          </div>
        )}

        {isLoading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#AF2EBF]" />
            <span>Loading Transaction Charges Settings...</span>
          </div>
        ) : (
          <>
            {/* SECTION 1: BUYER FEE */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-black text-white flex items-center gap-2">
                    <span>Buyer Fee</span>
                    <span className="px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[10px] font-bold">
                      Per Invoice / Per Cart
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Added to buyer&apos;s Total to Pay at Cart Checkout and Create Invoice. Goes 100% to Naznet Earnings, not Seller.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-black text-slate-400">₦</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    disabled={!canEditPrices}
                    value={settings.buyerFee}
                    onChange={(e) => handleBuyerFeeChange(e.target.value)}
                    className="w-36 px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-[#AF2EBF] rounded-xl text-base font-black text-white tabular-nums focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>
              <div className="text-[11px] text-purple-300 font-semibold bg-purple-950/30 border border-purple-800/40 rounded-xl px-3 py-2">
                Checkout preview: <strong className="text-white">Naznet Service Fee (Buyer): ₦{settings.buyerFee.toLocaleString('en-NG')}</strong>
              </div>
            </div>

            {/* SECTION 2: SELLER FEE TIERS TABLE */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-white">
                    Seller Fee Tiers (Deducted ONLY on Claim Funds)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Matched against Product Subtotal (without Delivery &amp; without Buyer Fee) when Seller enters Escrow Code to claim funds.
                  </p>
                </div>

                {canEditPrices && (
                  <button
                    type="button"
                    onClick={handleAddTier}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Tier</span>
                  </button>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900/90 text-[10.5px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-800">
                      <th className="py-2.5 px-3">Tier</th>
                      <th className="py-2.5 px-3">Min Subtotal (₦)</th>
                      <th className="py-2.5 px-3">Max Subtotal (₦)</th>
                      <th className="py-2.5 px-3">Seller Fee (₦)</th>
                      {canEditPrices && <th className="py-2.5 px-3 text-right">Remove</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {settings.sellerTiers.map((tier, idx) => (
                      <tr key={tier.id} className="hover:bg-slate-900/40">
                        <td className="py-2.5 px-3 font-bold text-slate-300 whitespace-nowrap">
                          Tier {idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <span className="text-slate-500 font-bold">₦</span>
                            <input
                              type="number"
                              min={0}
                              disabled={!canEditPrices}
                              value={tier.min}
                              onChange={(e) => handleTierChange(tier.id, 'min', e.target.value)}
                              className="w-32 px-2.5 py-1.5 bg-slate-900 border border-slate-700 focus:border-[#AF2EBF] rounded-lg text-xs font-bold text-white tabular-nums focus:outline-none disabled:opacity-60"
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <span className="text-slate-500 font-bold">₦</span>
                            <input
                              type="number"
                              min={0}
                              disabled={!canEditPrices}
                              value={tier.max}
                              onChange={(e) => handleTierChange(tier.id, 'max', e.target.value)}
                              className="w-32 px-2.5 py-1.5 bg-slate-900 border border-slate-700 focus:border-[#AF2EBF] rounded-lg text-xs font-bold text-white tabular-nums focus:outline-none disabled:opacity-60"
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <span className="text-amber-400 font-black">₦</span>
                            <input
                              type="number"
                              min={0}
                              disabled={!canEditPrices}
                              value={tier.fee}
                              onChange={(e) => handleTierChange(tier.id, 'fee', e.target.value)}
                              className="w-28 px-2.5 py-1.5 bg-slate-900 border border-amber-500/40 focus:border-amber-400 rounded-lg text-xs font-black text-amber-300 tabular-nums focus:outline-none disabled:opacity-60"
                            />
                          </div>
                        </td>
                        {canEditPrices && (
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              disabled={settings.sellerTiers.length <= 1}
                              onClick={() => handleRemoveTier(tier.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-950/40 disabled:opacity-30 cursor-pointer transition"
                              title="Remove tier"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* LIVE FEE SIMULATOR */}
              <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-200 flex items-center gap-1.5">
                    <Calculator className="w-4 h-4 text-[#AF2EBF]" />
                    <span>Live Charge Simulator (Test Product Subtotal)</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-400">₦</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={simSubtotalInput}
                      onChange={(e) => setSimSubtotalInput(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-36 px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs font-black text-white tabular-nums focus:outline-none focus:border-[#AF2EBF]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-slate-950 rounded-xl p-2.5 border border-slate-800">
                    <span className="text-[10px] text-slate-400 block">Shop Earnings (Subtotal)</span>
                    <span className="font-black text-white tabular-nums">
                      ₦{simCalc.subtotal.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <div className="bg-slate-950 rounded-xl p-2.5 border border-amber-500/30">
                    <span className="text-[10px] text-amber-300 block">Naznet Charge (Seller)</span>
                    <span className="font-black text-amber-300 tabular-nums">
                      - ₦{simCalc.sellerFee.toLocaleString('en-NG')}
                    </span>
                  </div>
                  <div className="bg-slate-950 rounded-xl p-2.5 border border-emerald-500/30">
                    <span className="text-[10px] text-emerald-300 block">Seller Will Receive</span>
                    <span className="font-black text-emerald-400 tabular-nums">
                      ₦{simCalc.netSellerReceives.toLocaleString('en-NG')}
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Total Naznet Earnings on this order (Buyer Fee ₦{settings.buyerFee.toLocaleString('en-NG')} + Seller Fee ₦{simCalc.sellerFee.toLocaleString('en-NG')}):{' '}
                  <strong className="text-purple-300">
                    ₦{(settings.buyerFee + simCalc.sellerFee).toLocaleString('en-NG')}
                  </strong>
                </p>
              </div>
            </div>

            {canEditPrices && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-purple-600 hover:brightness-110 disabled:opacity-60 text-white text-xs font-black flex items-center gap-2 shadow-lg shadow-purple-950/50 cursor-pointer transition"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving Charges...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Save Transaction Charges</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </form>

      {/* RECENT ORDERS WITH TRANSACTION CHARGES */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-xl space-y-3">
        <h3 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <Receipt className="w-4 h-4 text-[#AF2EBF]" />
          <span>Recent Transaction Charges Ledger ({earningsRows.length})</span>
        </h3>

        {earningsRows.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 bg-slate-950/60 rounded-2xl border border-slate-800">
            No transaction charges recorded on orders yet. Buyer and Seller fees will appear here automatically.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Order / Invoice</th>
                  <th className="py-2.5 px-3">Shop</th>
                  <th className="py-2.5 px-3 text-right">Subtotal</th>
                  <th className="py-2.5 px-3 text-right">Buyer Fee</th>
                  <th className="py-2.5 px-3 text-right">Seller Fee</th>
                  <th className="py-2.5 px-3 text-right">Naznet Earnings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {earningsRows.slice(0, 30).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-mono font-bold text-purple-300">
                      {row.orderRef}
                    </td>
                    <td className="py-2.5 px-3 text-slate-200 font-semibold">{row.shopName}</td>
                    <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">
                      ₦{row.subtotal.toLocaleString('en-NG')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-emerald-400 font-bold tabular-nums">
                      ₦{row.buyerFee.toLocaleString('en-NG')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-amber-300 font-bold tabular-nums">
                      ₦{row.sellerFee.toLocaleString('en-NG')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-white font-black tabular-nums">
                      ₦{row.naznetEarnings.toLocaleString('en-NG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
