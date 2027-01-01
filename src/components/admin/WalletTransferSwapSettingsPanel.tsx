import React, { useEffect, useState, useCallback } from 'react';
import { ArrowLeftRight, CheckCircle2, Loader2, Power, Send } from 'lucide-react';
import {
  DEFAULT_WALLET_SETTINGS,
  WalletTransferSwapSettings,
  adminFetchWalletSettings,
  adminSaveWalletSettings,
} from '../../lib/walletTransferSwap';

interface WalletTransferSwapSettingsPanelProps {
  onToast?: (msg: string) => void;
  readOnly?: boolean;
}

export const WalletTransferSwapSettingsPanel: React.FC<WalletTransferSwapSettingsPanelProps> = ({
  onToast,
  readOnly = false,
}) => {
  const [settings, setSettings] = useState<WalletTransferSwapSettings>(DEFAULT_WALLET_SETTINGS);
  const [maxPerTransferInput, setMaxPerTransferInput] = useState('50000');
  const [dailyLimitInput, setDailyLimitInput] = useState('200000');
  const [vtuToEbEnabled, setVtuToEbEnabled] = useState(true);
  const [ebToVtuEnabled, setEbToVtuEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetchWalletSettings();
      if (res.settings) {
        setSettings(res.settings);
        setMaxPerTransferInput(String(res.settings.maxPerTransfer));
        setDailyLimitInput(String(res.settings.dailyTransferLimit));
        setVtuToEbEnabled(res.settings.swapVtuToEasyBuyEnabled !== false);
        setEbToVtuEnabled(res.settings.swapEasyBuyToVtuEnabled !== false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const maxPerTransfer = Math.max(100, Math.round(Number(maxPerTransferInput) || 50000));
    const dailyTransferLimit = Math.max(
      maxPerTransfer,
      Math.round(Number(dailyLimitInput) || 200000)
    );
    setSaving(true);
    try {
      const res = await adminSaveWalletSettings({
        maxPerTransfer,
        dailyTransferLimit,
        swapVtuToEasyBuyEnabled: vtuToEbEnabled,
        swapEasyBuyToVtuEnabled: ebToVtuEnabled,
      });
      if (res.success && res.settings) {
        setSettings(res.settings);
        setMaxPerTransferInput(String(res.settings.maxPerTransfer));
        setDailyLimitInput(String(res.settings.dailyTransferLimit));
        onToast?.('Transfer & Swap Wallet settings saved.');
      } else {
        onToast?.(res.message || 'Could not save settings.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-black text-white flex items-center gap-2">
            <Send className="w-4 h-4 text-sky-400" />
            <span>Transfer Limits & Swap Wallet Controls</span>
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Minimum is fixed at ₦100. Fee is ₦0 (recorded in every transfer record).
          </p>
        </div>
        {settings.updatedAt && (
          <span className="text-[10px] text-slate-500">
            Updated {new Date(settings.updatedAt).toLocaleString('en-NG')} by {settings.updatedBy}
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading transfer & swap settings...</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-1.5">
              <label className="block text-xs font-bold text-slate-300">
                Maximum Per Transfer (₦)
              </label>
              <input
                type="number"
                min={100}
                step={100}
                disabled={readOnly}
                value={maxPerTransferInput}
                onChange={(e) => setMaxPerTransferInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm font-bold text-white font-mono focus:outline-none focus:border-[#AF2EBF] disabled:opacity-60"
              />
            </div>

            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-1.5">
              <label className="block text-xs font-bold text-slate-300">
                Daily Transfer Limit Per User (₦)
              </label>
              <input
                type="number"
                min={100}
                step={100}
                disabled={readOnly}
                value={dailyLimitInput}
                onChange={(e) => setDailyLimitInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm font-bold text-white font-mono focus:outline-none focus:border-[#AF2EBF] disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black text-white flex items-center gap-1.5">
                  <ArrowLeftRight className="w-3.5 h-3.5 text-purple-400" />
                  <span>VTU Wallet → EasyBuy Wallet</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Allow users to swap from VTU into EasyBuy.
                </p>
              </div>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setVtuToEbEnabled((p) => !p)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black border flex items-center gap-1.5 transition shrink-0 cursor-pointer disabled:opacity-50 ${
                  vtuToEbEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}
              >
                <Power className="w-3 h-3" />
                <span>{vtuToEbEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black text-white flex items-center gap-1.5">
                  <ArrowLeftRight className="w-3.5 h-3.5 text-teal-400" />
                  <span>EasyBuy Wallet → VTU Wallet</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Allow users to swap from EasyBuy into VTU.
                </p>
              </div>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setEbToVtuEnabled((p) => !p)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black border flex items-center gap-1.5 transition shrink-0 cursor-pointer disabled:opacity-50 ${
                  ebToVtuEnabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}
              >
                <Power className="w-3 h-3" />
                <span>{ebToVtuEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {!readOnly && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-[#AF2EBF] hover:bg-[#9723a6] disabled:opacity-60 text-white text-xs font-black flex items-center gap-2 transition cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{saving ? 'Saving...' : 'Save Transfer & Swap Settings'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </form>
  );
};
