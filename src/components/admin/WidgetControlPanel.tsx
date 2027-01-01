import React, { useState, useEffect, useMemo } from 'react';
import {
  Sliders,
  Lock,
  Unlock,
  Edit2,
  Check,
  X,
  RefreshCw,
  Search,
  AlertTriangle,
  CheckCircle2,
  Smartphone,
  PhoneCall,
  Zap,
  Droplet,
  GraduationCap,
  Wallet,
  ArrowUpRight,
  ArrowLeftRight,
  ReceiptText,
  Users,
  Headphones,
  ShoppingBag,
  ShoppingCart,
  Tv,
  Sparkles,
  Gift,
  Store,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  WIDGET_DEFINITIONS,
  WidgetKey,
  WidgetSettingRecord,
  fetchWidgetSettings,
  updateSingleWidgetSetting,
  bulkUpdateAllWidgetSettings,
  getCachedWidgetSettings,
} from '../../lib/widgetSettings';
import { recordStaffActionLog } from '../../lib/staffManagement';

interface WidgetControlPanelProps {
  callerRole: string;
  onNotify?: (msg: string) => void;
}

const WIDGET_ICONS: Record<WidgetKey, React.FC<{ className?: string }>> = {
  buy_data: Smartphone,
  airtime: PhoneCall,
  electricity: Zap,
  water_bill: Droplet,
  exam_pin: GraduationCap,
  fund_wallet: Wallet,
  transfer: ArrowUpRight,
  swap_wallet: ArrowLeftRight,
  transactions: ReceiptText,
  referral: Users,
  support: Headphones,
  naznet_easybuy: ShoppingBag,
  naznet_market: ShoppingCart,
  cable_tv: Tv,
  buy_direct: Sparkles,
  referral_commission: Gift,
  my_shop: Store,
};

const QUICK_MESSAGE_PRESETS = [
  'Temporarily unavailable for maintenance, please check back later.',
  'Market closed for stock update, will open by 8pm.',
  'Service paused due to provider upgrade — will be restored shortly.',
  'Currently undergoing security verification, please try again soon.',
];

export const WidgetControlPanel: React.FC<WidgetControlPanelProps> = ({
  callerRole,
  onNotify,
}) => {
  const normalizedRole = String(callerRole || '').toLowerCase().trim();
  const canManage =
    normalizedRole === 'super_admin' ||
    normalizedRole === 'admin_manager' ||
    normalizedRole === 'manager';

  const [settingsMap, setSettingsMap] = useState<Record<WidgetKey, WidgetSettingRecord>>(() =>
    getCachedWidgetSettings()
  );
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<WidgetKey | null>(null);
  const [bulkBusy, setBulkBusy] = useState<'close_all' | 'open_all' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'on' | 'off'>('all');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Edit Custom Message modal
  const [editingWidget, setEditingWidget] = useState<WidgetSettingRecord | null>(null);
  const [editMessageInput, setEditMessageInput] = useState('');
  const [savingMessage, setSavingMessage] = useState(false);

  // Bulk Confirmation Modal (Close All / Open All — never uses window.confirm)
  const [bulkConfirmModal, setBulkConfirmModal] = useState<'close_all' | 'open_all' | null>(null);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    'Naznet is under brief maintenance. Please check back shortly.'
  );

  const loadSettings = async () => {
    setLoading(true);
    try {
      const { map } = await fetchWidgetSettings(true);
      setSettingsMap(map);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setBanner({ type, text });
    onNotify?.(text);
  };

  const handleToggleWidget = async (widgetKey: WidgetKey) => {
    if (!canManage || savingKey) return;
    const current = settingsMap[widgetKey];
    const nextEnabled = !(current?.isEnabled !== false);
    const label = current?.label || widgetKey;

    setSavingKey(widgetKey);
    // Optimistic UI update
    setSettingsMap((prev) => ({
      ...prev,
      [widgetKey]: {
        ...prev[widgetKey],
        isEnabled: nextEnabled,
      },
    }));

    try {
      const res = await updateSingleWidgetSetting(widgetKey, { isEnabled: nextEnabled });
      if (!res.success || !res.map) {
        // Revert optimistic update
        setSettingsMap((prev) => ({
          ...prev,
          [widgetKey]: {
            ...prev[widgetKey],
            isEnabled: !nextEnabled,
          },
        }));
        showFeedback(res.error || `Could not update ${label}.`, 'error');
        return;
      }

      setSettingsMap(res.map);
      recordStaffActionLog(
        nextEnabled ? 'Widget Unlocked (ON)' : 'Widget Locked (OFF)',
        `${label} (${widgetKey}) turned ${nextEnabled ? 'ON' : 'OFF'}`
      ).catch(() => {});

      showFeedback(
        nextEnabled
          ? `${label} is now OPEN (ON) for all users.`
          : `${label} is now LOCKED (OFF) — users will see Unavailable popup.`,
        'success'
      );
    } finally {
      setSavingKey(null);
    }
  };

  const openEditMessageModal = (rec: WidgetSettingRecord) => {
    setEditingWidget(rec);
    setEditMessageInput(rec.customMessage || '');
  };

  const handleSaveCustomMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWidget || savingMessage) return;
    const trimmed = editMessageInput.trim();
    if (!trimmed) {
      showFeedback('Please enter a message to display to users.', 'error');
      return;
    }

    setSavingMessage(true);
    try {
      const res = await updateSingleWidgetSetting(editingWidget.widgetKey, {
        customMessage: trimmed,
      });
      if (!res.success || !res.map) {
        showFeedback(res.error || 'Could not save message.', 'error');
        return;
      }
      setSettingsMap(res.map);
      recordStaffActionLog(
        'Widget Message Updated',
        `${editingWidget.label}: "${trimmed.slice(0, 120)}"`
      ).catch(() => {});
      setEditingWidget(null);
      showFeedback(`Saved custom message for ${editingWidget.label}.`, 'success');
    } finally {
      setSavingMessage(false);
    }
  };

  const handleExecuteBulkAction = async () => {
    if (!bulkConfirmModal || bulkBusy) return;
    const action = bulkConfirmModal;
    setBulkConfirmModal(null);
    setBulkBusy(action);

    try {
      const isEnabled = action === 'open_all';
      const res = await bulkUpdateAllWidgetSettings({
        isEnabled,
        customMessage: !isEnabled && maintenanceMessage.trim() ? maintenanceMessage.trim() : undefined,
      });

      if (!res.success || !res.map) {
        showFeedback(res.error || 'Bulk widget update failed.', 'error');
        return;
      }

      setSettingsMap(res.map);
      recordStaffActionLog(
        isEnabled ? 'Opened All Widgets' : 'Closed All Widgets (Maintenance Mode)',
        isEnabled
          ? 'Admin unlocked all 16 widgets'
          : `Admin locked all 16 widgets — Message: ${maintenanceMessage.trim()}`
      ).catch(() => {});

      showFeedback(
        isEnabled
          ? 'All 16 widgets are now OPEN (ON) for users.'
          : 'Maintenance Mode active — All 16 widgets are now LOCKED (OFF).',
        'success'
      );
    } finally {
      setBulkBusy(null);
    }
  };

  const widgetRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return WIDGET_DEFINITIONS.map((def) => ({
      def,
      rec: settingsMap[def.widgetKey] || {
        widgetKey: def.widgetKey,
        label: def.label,
        isEnabled: true,
        customMessage: def.defaultMessage,
      },
    })).filter(({ def, rec }) => {
      if (statusFilter === 'on' && !rec.isEnabled) return false;
      if (statusFilter === 'off' && rec.isEnabled) return false;
      if (!q) return true;
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        rec.customMessage.toLowerCase().includes(q) ||
        def.widgetKey.toLowerCase().includes(q)
      );
    });
  }, [settingsMap, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const total = WIDGET_DEFINITIONS.length;
    let enabled = 0;
    for (const def of WIDGET_DEFINITIONS) {
      if (settingsMap[def.widgetKey]?.isEnabled !== false) {
        enabled += 1;
      }
    }
    return { total, enabled, locked: total - enabled };
  }, [settingsMap]);

  return (
    <div className="space-y-5 mt-6">
      {/* Hero Header Card */}
      <div className="bg-gradient-to-br from-slate-900 via-[#1a1033] to-slate-900 border border-purple-500/30 rounded-3xl p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#AF2EBF] to-[#7C3AED] text-white flex items-center justify-center shadow-lg shadow-purple-900/40 shrink-0">
              <Sliders className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white">
                  Widget Control / Feature Control
                </h2>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 border border-purple-400/30">
                  Per-Widget Lock
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Lock or unlock individual widgets instantly without shutting down the whole app. Locked widgets turn grey on Home and block direct links.
              </p>
            </div>
          </div>

          {/* Admin Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadSettings}
              disabled={loading}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-purple-400 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            {canManage && (
              <>
                <button
                  type="button"
                  disabled={Boolean(bulkBusy)}
                  onClick={() => setBulkConfirmModal('open_all')}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  {bulkBusy === 'open_all' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5" />
                  )}
                  <span>Open All Widgets</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(bulkBusy)}
                  onClick={() => setBulkConfirmModal('close_all')}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600 border border-rose-500/40 text-rose-200 hover:text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  {bulkBusy === 'close_all' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>Close All Widgets</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-3 gap-2.5 mt-4 pt-4 border-t border-white/10">
          <div className="bg-slate-950/60 border border-slate-800 rounded-2xl px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase text-slate-400">Total Widgets</div>
            <div className="text-lg font-black text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="bg-emerald-950/30 border border-emerald-500/20 rounded-2xl px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase text-emerald-300">Open (ON)</div>
            <div className="text-lg font-black text-emerald-400 mt-0.5">{stats.enabled}</div>
          </div>
          <div className="bg-rose-950/30 border border-rose-500/20 rounded-2xl px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase text-rose-300">Locked (OFF)</div>
            <div className="text-lg font-black text-rose-400 mt-0.5">{stats.locked}</div>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 border ${
            banner.type === 'success'
              ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search widget (e.g. Naznet Market, Buy Data, Transfer)..."
            className="w-full pl-10 pr-8 py-2 bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(['all', 'on', 'off'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-2 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                statusFilter === tab
                  ? 'bg-[#AF2EBF] text-white'
                  : 'bg-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              {tab === 'all'
                ? `All (${stats.total})`
                : tab === 'on'
                ? `Open (${stats.enabled})`
                : `Locked (${stats.locked})`}
            </button>
          ))}
        </div>
      </div>

      {/* Widgets List */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-lg">
        <div className="divide-y divide-slate-800/80">
          {widgetRows.map(({ def, rec }) => {
            const Icon = WIDGET_ICONS[def.widgetKey] || Sliders;
            const isEnabled = rec.isEnabled !== false;
            const isSavingThis = savingKey === def.widgetKey;

            return (
              <div
                key={def.widgetKey}
                className={`px-4 py-3.5 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isEnabled ? 'hover:bg-slate-800/35' : 'bg-rose-950/15 hover:bg-rose-950/25'
                }`}
              >
                {/* Left: Icon + Name + Message */}
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border transition ${
                      isEnabled
                        ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                        : 'bg-slate-800 text-slate-400 border-rose-500/40'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-black text-white">{def.label}</span>
                      {isEnabled ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <Unlock className="w-2.5 h-2.5" />
                          ON (Open)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                          <Lock className="w-2.5 h-2.5" />
                          OFF (Locked)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{def.description}</p>
                    <p
                      className={`text-[10.5px] mt-1 truncate ${
                        isEnabled ? 'text-slate-500' : 'text-rose-300 font-semibold'
                      }`}
                      title={rec.customMessage}
                    >
                      Message: &ldquo;{rec.customMessage}&rdquo;
                    </p>
                  </div>
                </div>

                {/* Right: Toggle ON/OFF + Edit Message */}
                <div className="flex items-center justify-end gap-2.5 shrink-0">
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEditMessageModal(rec)}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                      title="Edit custom unavailable message"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-purple-300" />
                      <span>Edit Message</span>
                    </button>
                  )}

                  {/* Toggle Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isEnabled}
                    disabled={!canManage || isSavingThis}
                    onClick={() => handleToggleWidget(def.widgetKey)}
                    className={`relative inline-flex items-center h-8 w-16 rounded-full p-1 transition-colors cursor-pointer disabled:opacity-60 border ${
                      isEnabled
                        ? 'bg-emerald-600 border-emerald-400/60'
                        : 'bg-rose-600/80 border-rose-400/60'
                    }`}
                    title={isEnabled ? `Tap to lock ${def.label}` : `Tap to unlock ${def.label}`}
                  >
                    <span
                      className={`text-[9px] font-black uppercase absolute ${
                        isEnabled ? 'left-2 text-white' : 'right-2 text-white'
                      }`}
                    >
                      {isSavingThis ? '...' : isEnabled ? 'ON' : 'OFF'}
                    </span>
                    <span
                      className={`w-6 h-6 rounded-full bg-white shadow-md transform transition-transform flex items-center justify-center ${
                        isEnabled ? 'translate-x-8' : 'translate-x-0'
                      }`}
                    >
                      {isSavingThis ? (
                        <Loader2 className="w-3 h-3 text-slate-700 animate-spin" />
                      ) : isEnabled ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Lock className="w-3 h-3 text-rose-600" />
                      )}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* EDIT MESSAGE MODAL */}
      {editingWidget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-purple-500/40 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-white">
                <Edit2 className="w-4 h-4" />
                <h3 className="text-sm font-black">Edit Message — {editingWidget.label}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingWidget(null)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomMessage} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-200 mb-1.5">
                  Message shown to users when {editingWidget.label} is locked
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={280}
                  value={editMessageInput}
                  onChange={(e) => setEditMessageInput(e.target.value)}
                  placeholder="e.g. Market closed for stock update, will open by 8pm"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white text-xs placeholder-slate-500 focus:outline-none resize-none"
                />
                <div className="text-right text-[10px] text-slate-500 mt-1">
                  {editMessageInput.length}/280
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Reasons
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_MESSAGE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setEditMessageInput(preset)}
                      className="text-left px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-200 transition cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingWidget(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingMessage}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] hover:brightness-110 text-white font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingMessage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Message</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BULK CLOSE ALL / OPEN ALL CONFIRMATION MODAL */}
      {bulkConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div
                className={`flex items-center gap-2 ${
                  bulkConfirmModal === 'open_all' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {bulkConfirmModal === 'open_all' ? (
                  <Unlock className="w-5 h-5" />
                ) : (
                  <ShieldAlert className="w-5 h-5" />
                )}
                <h3 className="text-sm font-black text-white">
                  {bulkConfirmModal === 'open_all'
                    ? 'Open All Widgets?'
                    : 'Close All Widgets (Maintenance Mode)?'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setBulkConfirmModal(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {bulkConfirmModal === 'open_all' ? (
              <p className="text-xs text-slate-300 leading-relaxed">
                This will immediately unlock all <strong className="text-white">16 widgets</strong> so users can access every service normally.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-300 leading-relaxed">
                  This will immediately lock all <strong className="text-white">16 widgets</strong> on Home and block their direct URLs. Admin Dashboard will remain fully accessible.
                </p>
                <div>
                  <label className="block text-[11px] font-bold text-slate-200 mb-1">
                    Maintenance Mode Message (applied to all widgets)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={280}
                    value={maintenanceMessage}
                    onChange={(e) => setMaintenanceMessage(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-950 border border-slate-700 focus:border-rose-500 rounded-xl text-white text-xs focus:outline-none resize-none"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setBulkConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkAction}
                className={`px-4 py-2 rounded-xl text-white text-xs font-black cursor-pointer ${
                  bulkConfirmModal === 'open_all'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {bulkConfirmModal === 'open_all' ? 'Yes, Open All' : 'Yes, Lock All Widgets'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
