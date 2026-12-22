import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  Loader2,
  Power,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  ShieldCheck,
} from 'lucide-react';
import {
  adminFetchPlusOneBalance,
  adminSyncPlusOnePlans,
} from '../../lib/plusOneData';
import {
  adminFetchProviderSettings,
  adminFetchVtugateBalance,
  adminTestVtugateConnection,
  adminSyncVtugatePlans,
  adminUpdateProviderSettings,
} from '../../lib/vtugate';

interface VtuProvidersCardProps {
  onNotify?: (msg: string) => void;
}

export const VtuProvidersCard: React.FC<VtuProvidersCardProps> = ({ onNotify }) => {
  const [loading, setLoading] = useState(true);
  const [plusoneEnabled, setPlusoneEnabled] = useState(true);
  const [vtugateEnabled, setVtugateEnabled] = useState(true);

  const [plusoneBalance, setPlusoneBalance] = useState<number | null>(null);
  const [plusoneConfigured, setPlusoneConfigured] = useState(false);
  const [plusoneLastSync, setPlusoneLastSync] = useState<string | null>(null);
  const [plusonePlansCount, setPlusonePlansCount] = useState<number>(0);

  const [vtugateBalance, setVtugateBalance] = useState<number | null>(null);
  const [vtugateConfigured, setVtugateConfigured] = useState(false);
  const [vtugateOnline, setVtugateOnline] = useState(false);
  const [vtugateLastSync, setVtugateLastSync] = useState<string | null>(null);
  const [vtugatePlansCount, setVtugatePlansCount] = useState<number>(0);
  const [vtugateMsg, setVtugateMsg] = useState<string>('');
  const [vtugateBusinessName, setVtugateBusinessName] = useState<string>('');
  const [vtugateKycStatus, setVtugateKycStatus] = useState<string>('');
  const [testingVtugate, setTestingVtugate] = useState(false);

  const [togglingProvider, setTogglingProvider] = useState<'plusonedata' | 'vtugate' | null>(null);
  const [syncingProvider, setSyncingProvider] = useState<'plusonedata' | 'vtugate' | null>(null);
  const [plusoneFeedback, setPlusoneFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [vtugateFeedback, setVtugateFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsRes, p1Bal, vtuBal] = await Promise.all([
        adminFetchProviderSettings(),
        adminFetchPlusOneBalance().catch(() => null),
        adminFetchVtugateBalance().catch(() => null),
      ]);

      if (settingsRes?.settings) {
        setPlusoneEnabled(settingsRes.settings.plusonedataEnabled);
        setVtugateEnabled(settingsRes.settings.vtugateEnabled);
      }
      if (settingsRes?.vtugate) {
        setVtugateConfigured(settingsRes.vtugate.configured);
        setVtugateLastSync(settingsRes.vtugate.lastSyncedAt);
        setVtugatePlansCount(settingsRes.vtugate.plansCount);
        setVtugateMsg(settingsRes.vtugate.message || '');
      }

      if (p1Bal) {
        setPlusoneConfigured(Boolean(p1Bal.configured));
        setPlusoneBalance(typeof p1Bal.balance === 'number' ? p1Bal.balance : null);
        setPlusoneLastSync(p1Bal.lastSyncedAt || null);
        setPlusonePlansCount(Number(p1Bal.lastSyncedCount || p1Bal.cachedPlansCount || 0));
      }

      if (vtuBal) {
        setVtugateConfigured(vtuBal.configured);
        setVtugateOnline(vtuBal.online);
        if (typeof vtuBal.balance === 'number') setVtugateBalance(vtuBal.balance);
        if (vtuBal.businessName) setVtugateBusinessName(vtuBal.businessName);
        if (vtuBal.kycStatus) setVtugateKycStatus(vtuBal.kycStatus);
        if (vtuBal.message) setVtugateMsg(vtuBal.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleToggle = async (provider: 'plusonedata' | 'vtugate') => {
    setTogglingProvider(provider);
    const nextVal = provider === 'plusonedata' ? !plusoneEnabled : !vtugateEnabled;
    try {
      const res = await adminUpdateProviderSettings(
        provider === 'plusonedata'
          ? { plusonedataEnabled: nextVal }
          : { vtugateEnabled: nextVal }
      );
      if (res.success && res.settings) {
        setPlusoneEnabled(res.settings.plusonedataEnabled);
        setVtugateEnabled(res.settings.vtugateEnabled);
        window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
        onNotify?.(res.message);
        if (provider === 'plusonedata') {
          setPlusoneFeedback({
            ok: true,
            msg: nextVal ? 'Widget 1 visible on Buy Data.' : 'Widget 1 hidden from Buy Data.',
          });
        } else {
          setVtugateFeedback({
            ok: true,
            msg: nextVal ? 'Widget 2 visible on Buy Data.' : 'Widget 2 hidden from Buy Data.',
          });
        }
      } else {
        onNotify?.(res.message);
      }
    } finally {
      setTogglingProvider(null);
    }
  };

  const handleSync = async (provider: 'plusonedata' | 'vtugate') => {
    setSyncingProvider(provider);
    try {
      if (provider === 'plusonedata') {
        setPlusoneFeedback(null);
        const res = await adminSyncPlusOnePlans({ force: true, hardSync: false });
        setPlusoneFeedback({
          ok: Boolean(res.success),
          msg:
            res.message ||
            (res.success ? 'PlusOneData plans synced.' : 'PlusOneData sync failed.'),
        });
        if (res.success) {
          if (typeof res.newCount === 'number') setPlusonePlansCount(res.newCount);
          setPlusoneLastSync(res.lastSyncedAt || new Date().toISOString());
          window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
        }
        onNotify?.(res.message || 'PlusOneData sync finished.');
      } else {
        setVtugateFeedback(null);
        const res = await adminSyncVtugatePlans();
        setVtugateFeedback({
          ok: Boolean(res.success),
          msg: res.message,
        });
        if (res.success) {
          if (typeof res.plansCount === 'number') setVtugatePlansCount(res.plansCount);
          setVtugateLastSync(res.syncedAt || new Date().toISOString());
          window.dispatchEvent(new CustomEvent('naznet_data_plans_updated'));
        }
        onNotify?.(res.message);
      }
    } finally {
      setSyncingProvider(null);
    }
  };

  const handleTestVtugate = async () => {
    setTestingVtugate(true);
    setVtugateFeedback(null);
    try {
      const res = await adminTestVtugateConnection();
      setVtugateConfigured(res.configured);
      setVtugateOnline(res.online);
      if (typeof res.balance === 'number') setVtugateBalance(res.balance);
      if (res.businessName) setVtugateBusinessName(res.businessName);
      if (res.kycStatus) setVtugateKycStatus(res.kycStatus);
      setVtugateFeedback({ ok: res.success, msg: res.message });
      onNotify?.(res.message);
    } finally {
      setTestingVtugate(false);
    }
  };

  const vtugateHealthy = vtugateBalance !== null && vtugateBalance > 5000;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Wifi className="w-4 h-4 text-purple-400" />
          <h3 className="text-xs font-black uppercase tracking-wider text-purple-200">
            Data Providers — Separate Widgets (Auto-Sync Every 30 Mins)
          </h3>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Providers</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Card 1: PlusOneData */}
        <div className="rounded-3xl bg-gradient-to-br from-purple-950/70 via-slate-900 to-slate-950 border border-purple-500/40 p-5 space-y-4 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-base font-black text-white">PlusOneData</h4>
                <span className="px-2 py-0.5 rounded-full bg-purple-600/40 border border-purple-400/50 text-[10px] font-black text-purple-200">
                  PRIMARY
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    plusoneConfigured
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      plusoneConfigured ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  <span>{plusoneConfigured ? 'Online' : 'No Key'}</span>
                </span>
              </div>
              <p className="text-[11px] text-purple-200/80 mt-0.5">
                Widget 1 on Buy Data page • Separate catalog (provider=&quot;plusonedata&quot;)
              </p>
            </div>

            <button
              type="button"
              disabled={togglingProvider === 'plusonedata'}
              onClick={() => handleToggle('plusonedata')}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition border shrink-0 ${
                plusoneEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-600'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{plusoneEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-purple-500/20">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Wallet Balance
              </span>
              <p className="text-lg font-black text-white tabular-nums mt-0.5">
                {plusoneBalance !== null
                  ? `₦${plusoneBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
                  : '—'}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-purple-500/20">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Synced Plans
              </span>
              <p className="text-lg font-black text-purple-300 tabular-nums mt-0.5">
                {plusonePlansCount}
              </p>
            </div>
          </div>

          {plusoneFeedback && (
            <div
              className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex items-start gap-2 ${
                plusoneFeedback.ok
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}
            >
              {plusoneFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span>{plusoneFeedback.msg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <span className="text-[10px] text-slate-400">
              Last sync:{' '}
              {plusoneLastSync ? new Date(plusoneLastSync).toLocaleTimeString() : 'Never'}
            </span>
            <button
              type="button"
              disabled={syncingProvider === 'plusonedata'}
              onClick={() => handleSync('plusonedata')}
              className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              {syncingProvider === 'plusonedata' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Sync Now</span>
            </button>
          </div>
        </div>

        {/* Card 2: VTUGate Managed Mode */}
        <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-blue-950/50 to-slate-950 border border-blue-500/40 p-5 space-y-4 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-base font-black text-white">VTUGate</h4>
                <span className="px-2 py-0.5 rounded-full bg-blue-600/40 border border-blue-400/50 text-[10px] font-black text-blue-200">
                  BACKUP • MANAGED MODE
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    vtugateHealthy
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      vtugateHealthy ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  <span>
                    {!vtugateConfigured
                      ? 'Key Not Set'
                      : vtugateHealthy
                      ? 'Balance OK'
                      : vtugateOnline
                      ? 'Low Balance'
                      : 'Offline'}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-blue-200/80 mt-0.5 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Widget 2 on Buy Data • Wallet-funded only (no auto-failover)</span>
              </p>
            </div>

            <button
              type="button"
              disabled={togglingProvider === 'vtugate'}
              onClick={() => handleToggle('vtugate')}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition border shrink-0 ${
                vtugateEnabled
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-600'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{vtugateEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-blue-500/20">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                VTUGate Balance
              </span>
              <p className="text-lg font-black text-white tabular-nums mt-0.5">
                {vtugateBalance !== null
                  ? `₦${vtugateBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`
                  : '—'}
              </p>
              <span className="text-[9.5px] text-slate-400">Green if &gt; ₦5,000</span>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/75 border border-blue-500/20">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Synced Plans
              </span>
              <p className="text-lg font-black text-blue-300 tabular-nums mt-0.5">
                {vtugatePlansCount}
              </p>
              <span className="text-[9.5px] text-slate-400">provider=&quot;vtugate&quot;</span>
            </div>
          </div>

          {!vtugateConfigured && (
            <div className="px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-950/40 text-[11px] font-semibold text-amber-200">
              Add <code className="font-mono font-bold">VTUGATE_API_KEY</code> in server environment
              secrets to activate live VTUGate Managed Mode balance and plan sync.
            </div>
          )}

          {(vtugateFeedback || (vtugateConfigured && vtugateMsg)) && (
            <div
              className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex items-start gap-2 ${
                vtugateFeedback
                  ? vtugateFeedback.ok
                    ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                    : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
                  : vtugateOnline
                  ? 'bg-blue-950/40 border-blue-500/30 text-blue-200'
                  : 'bg-rose-950/40 border-rose-500/30 text-rose-200'
              }`}
            >
              {vtugateFeedback?.ok || (!vtugateFeedback && vtugateOnline) ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <span>{vtugateFeedback ? vtugateFeedback.msg : vtugateMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800 flex-wrap">
            <span className="text-[10px] text-slate-400">
              {vtugateBusinessName
                ? `${vtugateBusinessName}${vtugateKycStatus ? ` • KYC: ${vtugateKycStatus}` : ''}`
                : `Last sync: ${
                    vtugateLastSync ? new Date(vtugateLastSync).toLocaleTimeString() : 'Never'
                  }`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={testingVtugate}
                onClick={handleTestVtugate}
                className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-blue-500/40 disabled:opacity-50 text-blue-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                {testingVtugate ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Test Connection</span>
              </button>
              <button
                type="button"
                disabled={syncingProvider === 'vtugate'}
                onClick={() => handleSync('vtugate')}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                {syncingProvider === 'vtugate' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Sync Now</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
