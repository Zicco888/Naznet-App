import React, { useCallback, useEffect, useMemo, useState } from 'react';
import emailjs from '@emailjs/browser';
import {
  Database,
  Image as ImageIcon,
  Mail,
  MessageSquare,
  CreditCard,
  Globe,
  MapPin,
  Bell,
  Plug,
  Search,
  RefreshCw,
  Plus,
  Copy,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  FolderOpen,
  ShieldCheck,
  Trash2,
  Send,
  X,
  FileCode2,
  Clock,
} from 'lucide-react';
import { buildStaffAuthHeaders } from '../../lib/staffManagement';
import { getActiveEasyBuyStaffSession } from '../../lib/easyBuyStaffApi';
import { EMAILJS_CONFIG } from '../../lib/emailjs';
import { VtuProvidersCard } from './VtuProvidersCard';

type IntegrationStatus = 'active' | 'inactive' | 'needs_attention' | 'error';

interface IntegrationSecretField {
  key: string;
  label: string;
  maskedValue: string;
  hasValue: boolean;
  revealable: boolean;
}

interface IntegrationItem {
  id: string;
  section: 'core' | 'other_found' | 'custom';
  name: string;
  category: string;
  icon:
    | 'database'
    | 'image'
    | 'mail'
    | 'message'
    | 'credit_card'
    | 'globe'
    | 'map'
    | 'bell'
    | 'plug';
  status: IntegrationStatus;
  statusLabel: string;
  descriptionHa: string;
  descriptionEn: string;
  url: string;
  dashboardUrl: string;
  openLabel?: string;
  docsUrl?: string;
  provider?: string;
  mode?: 'Live' | 'Test' | 'Demo' | 'Not Configured';
  usedIn?: string[];
  meta: Array<{ label: string; value: string }>;
  secrets: IntegrationSecretField[];
  lastCheckedAt: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  latencyMs?: number;
  supportsTestEmail?: boolean;
  supportsTestSms?: boolean;
  canDelete?: boolean;
}

interface IntegrationsPanelProps {
  callerRole: string;
  adminEmail?: string;
  onNotify?: (msg: string) => void;
}

function getIntegrationsAuthHeaders(): Record<string, string> {
  const ebSession = getActiveEasyBuyStaffSession();
  if (ebSession?.token && ebSession.staff.role === 'easybuy_ceo') {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${ebSession.token}`,
    };
  }
  return buildStaffAuthHeaders({
    'Content-Type': 'application/json',
    Accept: 'application/json',
  });
}

function renderIntegrationIcon(icon: IntegrationItem['icon']) {
  switch (icon) {
    case 'database':
      return <Database className="w-5 h-5 text-purple-300" />;
    case 'image':
      return <ImageIcon className="w-5 h-5 text-sky-300" />;
    case 'mail':
      return <Mail className="w-5 h-5 text-emerald-300" />;
    case 'message':
      return <MessageSquare className="w-5 h-5 text-green-300" />;
    case 'credit_card':
      return <CreditCard className="w-5 h-5 text-amber-300" />;
    case 'globe':
      return <Globe className="w-5 h-5 text-indigo-300" />;
    case 'map':
      return <MapPin className="w-5 h-5 text-rose-300" />;
    case 'bell':
      return <Bell className="w-5 h-5 text-yellow-300" />;
    default:
      return <Plug className="w-5 h-5 text-fuchsia-300" />;
  }
}

function getStatusBadgeStyle(status: IntegrationStatus): {
  badge: string;
  dot: string;
} {
  switch (status) {
    case 'active':
      return {
        badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
        dot: 'bg-emerald-400',
      };
    case 'needs_attention':
      return {
        badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
        dot: 'bg-amber-400',
      };
    case 'error':
      return {
        badge: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
        dot: 'bg-rose-400',
      };
    default:
      return {
        badge: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
        dot: 'bg-slate-400',
      };
  }
}

function formatCheckedTime(iso?: string): string {
  if (!iso) return 'Not checked yet';
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return 'Just now';
  }
}

export const IntegrationsPanel: React.FC<IntegrationsPanelProps> = ({
  callerRole,
  adminEmail = '',
  onNotify,
}) => {
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingAll, setCheckingAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastGlobalCheck, setLastGlobalCheck] = useState<string>('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'inactive' | 'needs_attention'
  >('all');

  const [testingId, setTestingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Secret reveal state (requires confirmation modal before calling reveal API)
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});
  const [confirmReveal, setConfirmReveal] = useState<{
    integrationId: string;
    integrationName: string;
    fieldKey: string;
    fieldLabel: string;
  } | null>(null);
  const [revealingBusy, setRevealingBusy] = useState(false);

  // Test Email modal state
  const [showTestEmailModal, setShowTestEmailModal] = useState(false);
  const [testEmailTarget, setTestEmailTarget] = useState(adminEmail || '');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<{ ok: boolean; msg: string } | null>(null);

  // Add Custom Integration modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDashboardUrl, setNewDashboardUrl] = useState('');
  const [newCategory, setNewCategory] = useState('Custom API');
  const [newDescription, setNewDescription] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [savingNew, setSavingNew] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [deletingId, setDeletingId] = useState<string | null>(null);

  const normalizedRole = (callerRole || '').toLowerCase().trim();
  const isSuperAdminAllowed =
    normalizedRole === 'super_admin' ||
    normalizedRole === 'admin' ||
    getActiveEasyBuyStaffSession()?.staff.role === 'easybuy_ceo';

  const loadIntegrations = useCallback(async (withLiveCheck = true) => {
    if (withLiveCheck) {
      setCheckingAll(true);
    } else {
      setLoading(true);
    }
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/integrations?check=${withLiveCheck ? 'true' : 'false'}`, {
        headers: getIntegrationsAuthHeaders(),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.message || 'Could not load Naznet Integrations.');
        return;
      }
      setItems(Array.isArray(data.items) ? data.items : []);
      setLastGlobalCheck(data.checkedAt || new Date().toISOString());
    } catch (err: any) {
      setErrorMsg(err?.message || 'Network error while checking integrations.');
    } finally {
      setLoading(false);
      setCheckingAll(false);
    }
  }, []);

  useEffect(() => {
    if (isSuperAdminAllowed) {
      loadIntegrations(true);
    } else {
      setLoading(false);
    }
  }, [isSuperAdminAllowed, loadIntegrations]);

  const handleCopy = async (value: string, key: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleTestSingle = async (item: IntegrationItem) => {
    setTestingId(item.id);
    try {
      const res = await fetch(`/api/admin/integrations/test/${encodeURIComponent(item.id)}`, {
        method: 'POST',
        headers: getIntegrationsAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      const ok = Boolean(res.ok && data?.ok);
      const nextStatus: IntegrationStatus = data?.status || (ok ? 'active' : 'error');
      const nextMessage = data?.message || (ok ? 'Working' : 'Failed to connect');

      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== item.id) return it;
          const nextMeta =
            item.id === 'pocketbase' && typeof data?.collectionsCount === 'number'
              ? it.meta.map((m) =>
                  m.label === 'Collections'
                    ? { ...m, value: `${data.collectionsCount} collections` }
                    : m
                )
              : it.meta;
          return {
            ...it,
            status: nextStatus,
            statusLabel: data?.statusLabel || it.statusLabel,
            lastCheckedAt: data?.checkedAt || new Date().toISOString(),
            lastTestOk: ok,
            lastTestMessage: nextMessage,
            latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : it.latencyMs,
            meta: nextMeta,
          };
        })
      );
      onNotify?.(`${item.name}: ${nextMessage}`);
    } catch (err: any) {
      const msg = `Failed: ${err?.message || 'Network error'}`;
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                status: 'error',
                statusLabel: 'Error',
                lastCheckedAt: new Date().toISOString(),
                lastTestOk: false,
                lastTestMessage: msg,
              }
            : it
        )
      );
      onNotify?.(`${item.name}: ${msg}`);
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmRevealSecret = async () => {
    if (!confirmReveal) return;
    setRevealingBusy(true);
    try {
      const res = await fetch('/api/admin/integrations/reveal-secret', {
        method: 'POST',
        headers: getIntegrationsAuthHeaders(),
        body: JSON.stringify({
          integrationId: confirmReveal.integrationId,
          fieldKey: confirmReveal.fieldKey,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.value) {
        onNotify?.(data?.message || 'Could not reveal key.');
        return;
      }
      const mapKey = `${confirmReveal.integrationId}:${confirmReveal.fieldKey}`;
      setRevealedSecrets((prev) => ({ ...prev, [mapKey]: String(data.value) }));
      setConfirmReveal(null);
    } catch (err: any) {
      onNotify?.(err?.message || 'Error revealing secret.');
    } finally {
      setRevealingBusy(false);
    }
  };

  const handleSendRealTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = testEmailTarget.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setTestEmailResult({ ok: false, msg: 'Please enter a valid Admin email address.' });
      return;
    }
    setSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const testCode = String(Math.floor(100000 + Math.random() * 900000));
      const client = (typeof window !== 'undefined' && (window as any).emailjs) || emailjs;
      await client.send(
        EMAILJS_CONFIG.serviceId,
        EMAILJS_CONFIG.templateId,
        {
          email: clean,
          passcode: testCode,
          time: '15 minutes (Admin Integrations Test)',
        },
        EMAILJS_CONFIG.publicKey
      );
      const okMsg = `Working — Test email sent to ${clean} via EmailJS (${EMAILJS_CONFIG.serviceId}). Check inbox & spam!`;
      setTestEmailResult({ ok: true, msg: okMsg });
      setItems((prev) =>
        prev.map((it) =>
          it.id === 'email_service'
            ? {
                ...it,
                status: 'active',
                statusLabel: 'Active',
                lastCheckedAt: new Date().toISOString(),
                lastTestOk: true,
                lastTestMessage: okMsg,
              }
            : it
        )
      );
      onNotify?.(`Test email sent to ${clean}`);
    } catch (err: any) {
      const errText = err?.text || err?.message || 'EmailJS send failed';
      setTestEmailResult({ ok: false, msg: `Failed: ${errText}` });
      setItems((prev) =>
        prev.map((it) =>
          it.id === 'email_service'
            ? {
                ...it,
                status: 'error',
                statusLabel: 'Error',
                lastCheckedAt: new Date().toISOString(),
                lastTestOk: false,
                lastTestMessage: `Failed: ${errText}`,
              }
            : it
        )
      );
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleAddCustomIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (!newName.trim() || !newUrl.trim()) {
      setAddError('Please enter both Integration Name and URL.');
      return;
    }
    setSavingNew(true);
    try {
      const res = await fetch('/api/admin/integrations/custom', {
        method: 'POST',
        headers: getIntegrationsAuthHeaders(),
        body: JSON.stringify({
          name: newName.trim(),
          url: newUrl.trim(),
          dashboardUrl: newDashboardUrl.trim() || newUrl.trim(),
          category: newCategory.trim() || 'Custom API',
          description: newDescription.trim(),
          apiKey: newApiKey.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setAddError(data?.message || 'Failed to add integration.');
        return;
      }
      setShowAddModal(false);
      setNewName('');
      setNewUrl('');
      setNewDashboardUrl('');
      setNewCategory('Custom API');
      setNewDescription('');
      setNewApiKey('');
      onNotify?.(data.message || 'Custom integration saved.');
      await loadIntegrations(false);
    } catch (err: any) {
      setAddError(err?.message || 'Network error while saving integration.');
    } finally {
      setSavingNew(false);
    }
  };

  const handleDeleteCustom = async (item: IntegrationItem) => {
    setDeletingId(item.id);
    try {
      const res = await fetch(`/api/admin/integrations/custom/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        headers: getIntegrationsAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        onNotify?.(data?.message || 'Could not delete integration.');
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      onNotify?.(`${item.name} removed.`);
    } finally {
      setDeletingId(null);
    }
  };

  const stats = useMemo(() => {
    const active = items.filter((i) => i.status === 'active').length;
    const inactive = items.filter((i) => i.status === 'inactive').length;
    const attention = items.filter(
      (i) => i.status === 'needs_attention' || i.status === 'error'
    ).length;
    return { total: items.length, active, inactive, attention };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'active' && item.status !== 'active') return false;
      if (statusFilter === 'inactive' && item.status !== 'inactive') return false;
      if (
        statusFilter === 'needs_attention' &&
        item.status !== 'needs_attention' &&
        item.status !== 'error'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.descriptionHa.toLowerCase().includes(q) ||
        item.descriptionEn.toLowerCase().includes(q) ||
        (item.provider || '').toLowerCase().includes(q) ||
        (item.url || '').toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, statusFilter]);

  const coreFiltered = filteredItems.filter((i) => i.section === 'core');
  const otherFiltered = filteredItems.filter((i) => i.section === 'other_found');
  const customFiltered = filteredItems.filter((i) => i.section === 'custom');

  if (!isSuperAdminAllowed) {
    return (
      <div className="bg-rose-950/40 border border-rose-800/60 rounded-3xl p-8 text-center space-y-3">
        <ShieldCheck className="w-12 h-12 text-rose-400 mx-auto" />
        <h3 className="text-lg font-black text-white">Access Restricted — Super Admin Only</h3>
        <p className="text-xs text-rose-300 max-w-md mx-auto">
          Only Super Admin / CEO can access Naznet Integrations, API endpoints, and masked keys.
        </p>
      </div>
    );
  }

  const renderCard = (item: IntegrationItem) => {
    const badgeStyle = getStatusBadgeStyle(item.status);
    const isTesting = testingId === item.id;

    return (
      <div
        key={item.id}
        className="bg-slate-900/95 border border-slate-800 hover:border-purple-500/40 rounded-3xl p-5 flex flex-col justify-between gap-4 transition shadow-lg"
      >
        {/* Top Row: Icon + Name + Status Badge */}
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center shrink-0">
                {renderIntegrationIcon(item.icon)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-white leading-tight">{item.name}</h3>
                  {item.mode && (
                    <span
                      className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-md border ${
                        item.mode === 'Live'
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-600/40'
                          : item.mode === 'Test' || item.mode === 'Demo'
                          ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {item.mode}
                    </span>
                  )}
                </div>
                <p className="text-[10px] font-bold text-purple-300 mt-0.5">
                  {item.category}
                  {item.provider ? ` • ${item.provider}` : ''}
                </p>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-black shrink-0 ${badgeStyle.badge}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${badgeStyle.dot}`} />
              <span>{item.statusLabel}</span>
            </span>
          </div>

          {/* Bilingual Explanation (Hausa + English) */}
          <div className="p-3 rounded-2xl bg-slate-950/80 border border-slate-800/90 space-y-1">
            <p className="text-xs font-semibold text-slate-100 leading-relaxed">
              {item.descriptionHa}
            </p>
            {item.descriptionEn && (
              <p className="text-[11px] text-slate-400 leading-relaxed">{item.descriptionEn}</p>
            )}
          </div>

          {/* Live URL / Endpoint Box */}
          {item.url && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800">
              <div className="min-w-0 flex-1">
                <span className="text-[9px] uppercase font-black tracking-wider text-slate-500 block">
                  Connected Endpoint / Link
                </span>
                <p className="text-[11px] font-mono text-emerald-300 truncate">{item.url}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(item.url, `url_${item.id}`)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-purple-600 text-slate-200 hover:text-white text-[10px] font-black inline-flex items-center gap-1 shrink-0 cursor-pointer transition"
              >
                {copiedKey === `url_${item.id}` ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Metadata Pills */}
          {item.meta.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {item.meta.map((m, idx) => (
                <div
                  key={`${item.id}_meta_${idx}`}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-950/60 border border-slate-800/80 text-[10.5px] flex items-center justify-between gap-2"
                >
                  <span className="text-slate-400 shrink-0">{m.label}:</span>
                  <span className="font-bold text-slate-200 truncate">{m.value}</span>
                </div>
              ))}
            </div>
          )}

          {/* Masked API Keys / Credentials (Never shown unmasked by default) */}
          {item.secrets.length > 0 && (
            <div className="space-y-1.5">
              {item.secrets.map((sec) => {
                const mapKey = `${item.id}:${sec.key}`;
                const revealedVal = revealedSecrets[mapKey];
                return (
                  <div
                    key={mapKey}
                    className="px-3 py-2 rounded-xl bg-purple-950/25 border border-purple-800/40 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="text-[9.5px] font-bold text-purple-300 block">
                        {sec.label}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-white break-all">
                        {revealedVal || sec.maskedValue}
                      </span>
                    </div>
                    {sec.revealable && sec.hasValue && (
                      <div className="flex items-center gap-1 shrink-0">
                        {revealedVal ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCopy(revealedVal, `sec_${mapKey}`)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedKey === `sec_${mapKey}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedSecrets((prev) => {
                                  const next = { ...prev };
                                  delete next[mapKey];
                                  return next;
                                })
                              }
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <EyeOff className="w-3 h-3" />
                              <span>Hide</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmReveal({
                                integrationId: item.id,
                                integrationName: item.name,
                                fieldKey: sec.key,
                                fieldLabel: sec.label,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-purple-700/60 hover:bg-purple-600 text-white text-[10px] font-black inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Show</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Used In Codebase Files */}
          {item.usedIn && item.usedIn.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-slate-400">
              <FileCode2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span className="font-bold text-slate-300">Used in:</span>
              {item.usedIn.map((file) => (
                <span
                  key={file}
                  className="font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300"
                >
                  {file}
                </span>
              ))}
            </div>
          )}

          {/* Live Test Status Feedback */}
          {item.lastTestMessage && (
            <div
              className={`px-3 py-2 rounded-xl border text-[11px] font-bold flex items-start gap-2 ${
                item.lastTestOk === true
                  ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                  : item.status === 'needs_attention' || item.status === 'inactive'
                  ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                  : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
              }`}
            >
              {item.lastTestOk === true ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : item.status === 'needs_attention' || item.status === 'inactive' ? (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <span className="leading-snug">{item.lastTestMessage}</span>
            </div>
          )}
        </div>

        {/* Footer: Last Checked + Action Buttons */}
        <div className="pt-3 border-t border-slate-800/90 flex items-center justify-between gap-2 flex-wrap">
          <div className="text-[10px] text-slate-400 flex items-center gap-1">
            <Clock className="w-3 h-3" />
            <span>Checked: {formatCheckedTime(item.lastCheckedAt)}</span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={isTesting}
              onClick={() => handleTestSingle(item)}
              className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              {isTesting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isTesting ? 'Testing...' : 'Test Connection'}</span>
            </button>

            {item.supportsTestEmail && (
              <button
                type="button"
                onClick={() => {
                  setTestEmailResult(null);
                  setShowTestEmailModal(true);
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-black inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Test Email</span>
              </button>
            )}

            {item.supportsTestSms && (
              <button
                type="button"
                disabled={isTesting}
                onClick={() => handleTestSingle(item)}
                className="px-3 py-1.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 text-[11px] font-black inline-flex items-center gap-1 cursor-pointer transition"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Test SMS</span>
              </button>
            )}

            {item.dashboardUrl && /^https?:\/\//i.test(item.dashboardUrl) && (
              <a
                href={item.dashboardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-[11px] font-bold inline-flex items-center gap-1 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{item.openLabel || 'Open'}</span>
              </a>
            )}

            {item.canDelete && (
              <button
                type="button"
                disabled={deletingId === item.id}
                onClick={() => handleDeleteCustom(item)}
                title="Remove custom integration"
                className="p-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 cursor-pointer transition"
              >
                {deletingId === item.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Top Folder Header Banner */}
      <div className="bg-gradient-to-br from-[#1d0b36] via-slate-900 to-slate-950 border border-purple-500/40 rounded-3xl p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-purple-600/25 border border-purple-500/50 flex items-center justify-center shrink-0">
              <FolderOpen className="w-6 h-6 text-purple-300" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  Naznet Integrations — Duk Links da aka haɗa da Naznet
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-purple-600/30 border border-purple-400/50 text-[10px] font-black text-purple-200 uppercase">
                  Super Admin Only
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                Duk APIs, Services da Links da App ɗin ke amfani da su — a wuri guda. Idan wani ya
                daina aiki, zaka gani a nan.
              </p>
              {lastGlobalCheck && (
                <p className="text-[10px] text-slate-400">
                  Last live scan: {formatCheckedTime(lastGlobalCheck)}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              type="button"
              disabled={checkingAll}
              onClick={() => loadIntegrations(true)}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-black inline-flex items-center gap-2 cursor-pointer transition"
            >
              <RefreshCw className={`w-4 h-4 ${checkingAll ? 'animate-spin' : ''}`} />
              <span>{checkingAll ? 'Checking All...' : 'Re-Check All'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAddError(null);
                setShowAddModal(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-lg shadow-emerald-950/50 cursor-pointer transition"
            >
              <Plus className="w-4 h-4" />
              <span>Add New Integration</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5">
          <div className="p-3.5 rounded-2xl bg-slate-950/80 border border-slate-800">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Total Connected</span>
            <p className="text-xl font-black text-white mt-0.5">{stats.total}</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-700/40">
            <span className="text-[10px] font-bold text-emerald-300 uppercase">Active / Live</span>
            <p className="text-xl font-black text-emerald-400 mt-0.5">{stats.active}</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-amber-950/30 border border-amber-700/40">
            <span className="text-[10px] font-bold text-amber-300 uppercase">Needs Attention</span>
            <p className="text-xl font-black text-amber-300 mt-0.5">{stats.attention}</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-700/60">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Inactive</span>
            <p className="text-xl font-black text-slate-300 mt-0.5">{stats.inactive}</p>
          </div>
        </div>
      </div>

      {/* Separate VTU Data Provider Cards (PlusOneData + VTUGate Managed Mode) */}
      <VtuProvidersCard onNotify={onNotify} />

      {/* Search + Status Filter Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search integration..."
            className="w-full bg-slate-900 border border-slate-800 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'all', label: `All (${stats.total})` },
              { key: 'active', label: `Active (${stats.active})` },
              { key: 'inactive', label: `Inactive (${stats.inactive})` },
              { key: 'needs_attention', label: `Needs Attention (${stats.attention})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                statusFilter === tab.key
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-950/60'
                  : 'bg-slate-900 text-slate-300 border border-slate-800 hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/60 text-xs font-bold text-rose-200 flex items-center gap-2">
          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-400 bg-slate-900/60 border border-slate-800 rounded-3xl">
          <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
          <p className="text-xs font-bold">
            Scanning &amp; testing live connections (PocketBase, Cloudinary, EmailJS, Gateways)...
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Core Integrations Folder */}
          {coreFiltered.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Plug className="w-4 h-4 text-purple-400" />
                <h3 className="text-xs font-black uppercase tracking-wider text-purple-200">
                  Core Naznet Integrations ({coreFiltered.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {coreFiltered.map(renderCard)}
              </div>
            </div>
          )}

          {/* Other Connections Auto-Found in Code / .env */}
          {otherFiltered.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <FileCode2 className="w-4 h-4 text-amber-400" />
                <h3 className="text-xs font-black uppercase tracking-wider text-amber-200">
                  Other Connections Found in Code / .env ({otherFiltered.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {otherFiltered.map(renderCard)}
              </div>
            </div>
          )}

          {/* Custom Added Integrations */}
          {customFiltered.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-black uppercase tracking-wider text-emerald-200">
                  Custom Integrations Added by Admin ({customFiltered.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {customFiltered.map(renderCard)}
              </div>
            </div>
          )}

          {filteredItems.length === 0 && (
            <div className="py-12 text-center bg-slate-900/70 border border-slate-800 rounded-3xl text-xs text-slate-400">
              No integrations matched your search or status filter.
            </div>
          )}
        </div>
      )}

      {/* Confirm Reveal Secret Modal */}
      {confirmReveal && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-950 border border-purple-500/60 rounded-3xl p-6 space-y-4 text-center shadow-2xl">
            <Eye className="w-10 h-10 mx-auto text-purple-400" />
            <h3 className="text-base font-black text-white">Reveal API Key / Credential?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              You are about to reveal{' '}
              <strong className="text-white">{confirmReveal.fieldLabel}</strong> for{' '}
              <strong className="text-purple-300">{confirmReveal.integrationName}</strong>. Make
              sure nobody is viewing your screen.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                disabled={revealingBusy}
                onClick={() => setConfirmReveal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={revealingBusy}
                onClick={handleConfirmRevealSecret}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {revealingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Reveal Key</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Test Email Modal */}
      {showTestEmailModal && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSendRealTestEmail}
            className="w-full max-w-md bg-slate-950 border border-emerald-500/50 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Mail className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-black text-white">Send Test Forgot-Password Email</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTestEmailModal(false)}
                className="p-1.5 rounded-xl bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              This sends a real OTP test email via <strong className="text-emerald-300">EmailJS</strong>{' '}
              (the exact service used by Forgot Password) to verify email delivery.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Admin Email Address *
              </label>
              <input
                type="email"
                required
                value={testEmailTarget}
                onChange={(e) => setTestEmailTarget(e.target.value)}
                placeholder="admin@example.com"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            {testEmailResult && (
              <div
                className={`p-3 rounded-xl border text-xs font-bold ${
                  testEmailResult.ok
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                    : 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                }`}
              >
                {testEmailResult.msg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowTestEmailModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={sendingTestEmail}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {sendingTestEmail ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{sendingTestEmail ? 'Sending...' : 'Send Test Email'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* + Add New Integration Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCustomIntegration}
            className="w-full max-w-lg bg-slate-950 border border-purple-500/50 rounded-3xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-black text-white">Add New Integration Link</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-xl bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Integration Name *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. VTU Data Provider API / Termii SMS"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Category *
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white font-semibold"
                >
                  <option value="Custom API">Custom API</option>
                  <option value="VTU / Telecom">VTU / Telecom</option>
                  <option value="Payments">Payments</option>
                  <option value="Email & OTP">Email &amp; OTP</option>
                  <option value="Messaging / SMS">Messaging / SMS</option>
                  <option value="Database">Database</option>
                  <option value="Media Storage">Media Storage</option>
                  <option value="Hosting & Domain">Hosting &amp; Domain</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  API Key / Token (Optional, Stored Masked)
                </label>
                <input
                  type="password"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder="Optional key"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  API / Service URL *
                </label>
                <input
                  type="url"
                  required
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://api.example.com"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Dashboard URL (Optional — defaults to Service URL)
                </label>
                <input
                  type="url"
                  value={newDashboardUrl}
                  onChange={(e) => setNewDashboardUrl(e.target.value)}
                  placeholder="https://dashboard.example.com"
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Description (Hausa or English) *
                </label>
                <textarea
                  rows={3}
                  required
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Explain what this API / Link does for Naznet..."
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
              </div>
            </div>

            {addError && (
              <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/60 text-xs font-bold text-rose-200">
                {addError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingNew}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingNew && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Integration</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
