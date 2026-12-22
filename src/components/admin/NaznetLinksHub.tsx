import React, { useState, useEffect, useMemo, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  Link2,
  FolderOpen,
  Copy,
  Check,
  ExternalLink,
  QrCode,
  Search,
  Plus,
  Edit2,
  Trash2,
  Globe,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Download,
  RefreshCw,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {
  NaznetLinkCategory,
  NaznetLinkItem,
  NaznetLinkStatus,
  NAZNET_LINK_SECTIONS,
  fetchNaznetLinks,
  createNaznetLink,
  updateNaznetLink,
  deleteNaznetLink,
  syncNaznetLinksOrigin,
  isSafeHttpUrl,
  sanitizeSafeHttpUrl,
  formatDisplayUrl,
} from '../../lib/naznetLinks';
import {
  APP_BASE_URL,
  SHARED_APP_BASE_URL,
  APP_DOMAIN,
  getAppBaseUrl,
  normalizeBaseDomainUrl,
  classifyLinkPublicStatus,
  ensurePublicLinkUrl,
} from '../../config/appUrl';

interface NaznetLinksHubProps {
  callerRole: string;
  onNotify?: (msg: string) => void;
}

const SECTION_ICONS: Record<NaznetLinkCategory, React.FC<{ className?: string }>> = {
  main_app: Globe,
  staff_branch: ShieldCheck,
  store_links: Smartphone,
  other_links: Sparkles,
};

const SECTION_ACCENTS: Record<
  NaznetLinkCategory,
  { headerBg: string; iconBox: string; badge: string }
> = {
  main_app: {
    headerBg: 'from-purple-950/60 to-slate-900/80 border-purple-500/30',
    iconBox: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    badge: 'bg-purple-500/20 text-purple-200 border-purple-500/30',
  },
  staff_branch: {
    headerBg: 'from-indigo-950/60 to-slate-900/80 border-indigo-500/30',
    iconBox: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    badge: 'bg-indigo-500/20 text-indigo-200 border-indigo-500/30',
  },
  store_links: {
    headerBg: 'from-amber-950/50 to-slate-900/80 border-amber-500/30',
    iconBox: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-500/30',
  },
  other_links: {
    headerBg: 'from-emerald-950/50 to-slate-900/80 border-emerald-500/30',
    iconBox: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/30',
  },
};

function getEmptyStoreCtaLabel(link: NaznetLinkItem): string {
  const slug = String(link.slug || '').toLowerCase();
  const name = String(link.name || '').toLowerCase();
  if (slug === 'google_play_store' || name.includes('play store')) {
    return 'Add Play Store Link';
  }
  if (slug === 'apple_app_store' || name.includes('app store')) {
    return 'Add App Store Link';
  }
  if (slug === 'direct_apk_download' || name.includes('apk')) {
    return 'Add APK Link';
  }
  return 'Add Link';
}

function getEmptyPlaceholderText(link: NaznetLinkItem): string {
  const slug = String(link.slug || '').toLowerCase();
  const name = String(link.name || '').toLowerCase();
  if (slug === 'google_play_store' || name.includes('play store')) {
    return 'Coming Soon - Not Yet Uploaded';
  }
  if (slug === 'apple_app_store' || name.includes('app store')) {
    return 'Coming Soon';
  }
  return link.description || 'Not Yet Added - Paste link anytime';
}

export const NaznetLinksHub: React.FC<NaznetLinksHubProps> = ({
  callerRole,
  onNotify,
}) => {
  const normalizedRole = String(callerRole || '').toLowerCase().trim();
  const canManage =
    normalizedRole === 'super_admin' ||
    normalizedRole === 'admin_manager' ||
    normalizedRole === 'manager';

  const [links, setLinks] = useState<NaznetLinkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeBaseUrl, setActiveBaseUrl] = useState<string>(() => getAppBaseUrl());
  const [syncingDomain, setSyncingDomain] = useState(false);
  const [showDomainModal, setShowDomainModal] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [domainError, setDomainError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | NaznetLinkCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit Modal state
  const [showEditorModal, setShowEditorModal] = useState(false);
  const [editingLink, setEditingLink] = useState<NaznetLinkItem | null>(null);
  const [formName, setFormName] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formCategory, setFormCategory] = useState<NaznetLinkCategory>('other_links');
  const [formDescription, setFormDescription] = useState('');
  const [formStatus, setFormStatus] = useState<NaznetLinkStatus>('Active');
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete inline confirmation
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // QR Code Modal state
  const [qrModalLink, setQrModalLink] = useState<NaznetLinkItem | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  const loadLinks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchNaznetLinks();
      setLinks(res.items);
      if (res.origin) setActiveBaseUrl(res.origin);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLinks();
  }, [loadLinks]);

  const handleCopy = async (link: NaznetLinkItem) => {
    const publicUrl = ensurePublicLinkUrl(link.url, link.appPath);
    if (!publicUrl) {
      onNotify?.('No URL added yet — click Edit to add this link.');
      return;
    }
    try {
      await navigator.clipboard.writeText(publicUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = publicUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(link.id);
    onNotify?.(`Copied Public Link: ${link.name}`);
    setTimeout(() => {
      setCopiedId((prev) => (prev === link.id ? null : prev));
    }, 1800);
  };

  const handleOpenQrModal = async (link: NaznetLinkItem) => {
    const publicUrl = ensurePublicLinkUrl(link.url, link.appPath);
    if (!isSafeHttpUrl(publicUrl)) {
      onNotify?.('Add a valid URL first to generate a QR code.');
      return;
    }
    setQrModalLink({ ...link, url: publicUrl });
    setQrDataUrl(null);
    setQrLoading(true);
    try {
      const dataUrl = await QRCode.toDataURL(publicUrl, {
        width: 320,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#1E1B4B',
          light: '#FFFFFF',
        },
      });
      setQrDataUrl(dataUrl);
    } catch {
      setBanner({ type: 'error', text: 'Could not generate QR code for this link.' });
      setQrModalLink(null);
    } finally {
      setQrLoading(false);
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl || !qrModalLink) return;
    const slugName = qrModalLink.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `naznet-qr-${slugName || 'link'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify?.('QR Code downloaded ✓');
  };

  const openAddModal = () => {
    setEditingLink(null);
    setFormName('');
    setFormUrl('');
    setFormCategory('other_links');
    setFormDescription('');
    setFormStatus('Active');
    setFormError(null);
    setShowEditorModal(true);
  };

  const openEditModal = (link: NaznetLinkItem) => {
    setEditingLink(link);
    setFormName(link.name);
    setFormUrl(link.url || '');
    setFormCategory(link.category);
    setFormDescription(link.description || '');
    setFormStatus(link.url ? 'Active' : link.status || 'Coming Soon');
    setFormError(null);
    setShowEditorModal(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = formName.trim();
    if (!trimmedName) {
      setFormError('Link name is required.');
      return;
    }

    const urlCheck = sanitizeSafeHttpUrl(formUrl);
    if (!urlCheck.valid) {
      setFormError('Please enter a valid http:// or https:// URL (or leave empty for Coming Soon).');
      return;
    }

    const resolvedStatus: NaznetLinkStatus = urlCheck.url ? formStatus : 'Coming Soon';

    setSavingForm(true);
    try {
      if (editingLink) {
        const res = await updateNaznetLink(editingLink.id, {
          name: trimmedName,
          url: urlCheck.url,
          category: formCategory,
          description: formDescription.trim(),
          status: resolvedStatus,
          isActive: resolvedStatus === 'Active',
        });
        if (!res.success || !res.item) {
          setFormError(res.error || 'Could not update link.');
          return;
        }
        setLinks((prev) => prev.map((l) => (l.id === res.item!.id ? res.item! : l)));
        setShowEditorModal(false);
        setBanner({ type: 'success', text: `Updated "${res.item.name}" successfully.` });
        onNotify?.(`Updated: ${res.item.name}`);
      } else {
        const res = await createNaznetLink({
          name: trimmedName,
          url: urlCheck.url,
          category: formCategory,
          description: formDescription.trim(),
          status: resolvedStatus,
          isActive: resolvedStatus === 'Active',
        });
        if (!res.success || !res.item) {
          setFormError(res.error || 'Could not add custom link.');
          return;
        }
        setLinks((prev) => [...prev, res.item!]);
        setShowEditorModal(false);
        setBanner({ type: 'success', text: `Added custom link "${res.item.name}".` });
        onNotify?.(`Added: ${res.item.name}`);
      }
    } finally {
      setSavingForm(false);
    }
  };

  const handleConfirmDelete = async (link: NaznetLinkItem) => {
    const res = await deleteNaznetLink(link.id);
    setDeletingId(null);
    if (!res.success) {
      setBanner({ type: 'error', text: res.error || 'Failed to delete link.' });
      return;
    }
    setLinks((prev) => prev.filter((l) => l.id !== link.id));
    setBanner({ type: 'success', text: `Deleted "${link.name}".` });
    onNotify?.(`Deleted: ${link.name}`);
  };

  const openSyncDomainModal = () => {
    setDomainInput(activeBaseUrl || APP_BASE_URL);
    setDomainError(null);
    setShowDomainModal(true);
  };

  const handleSaveDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setDomainError(null);
    const check = normalizeBaseDomainUrl(domainInput);
    if (!check.valid || !check.origin) {
      setDomainError(check.error || 'Enter a valid domain (e.g. https://www.naznet.com).');
      return;
    }

    setSyncingDomain(true);
    setBanner(null);
    try {
      const res = await syncNaznetLinksOrigin(check.origin);
      if (res.success && res.items && res.items.length > 0) {
        const nextOrigin = res.origin || check.origin;
        setActiveBaseUrl(nextOrigin);
        setLinks(res.items);
        setShowDomainModal(false);
        setBanner({
          type: 'success',
          text: `Domain Updated - All links now use new domain (${nextOrigin})`,
        });
        onNotify?.('Domain Updated - All links now use new domain');
      } else {
        setDomainError(
          res.error || 'Could not update domain. Sign in as Super Admin or Admin Manager.'
        );
      }
    } finally {
      setSyncingDomain(false);
    }
  };

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return links.filter((link) => {
      if (activeCategory !== 'all' && link.category !== activeCategory) return false;
      if (!q) return true;
      return (
        link.name.toLowerCase().includes(q) ||
        link.url.toLowerCase().includes(q) ||
        link.description.toLowerCase().includes(q) ||
        link.category.toLowerCase().includes(q)
      );
    });
  }, [links, searchQuery, activeCategory]);

  const stats = useMemo(() => {
    const total = links.length;
    const active = links.filter((l) => Boolean(l.url) && l.status !== 'Coming Soon').length;
    const comingSoon = total - active;
    return { total, active, comingSoon };
  }, [links]);

  const sectionsToRender = useMemo(() => {
    return NAZNET_LINK_SECTIONS.filter(
      (sec) => activeCategory === 'all' || sec.id === activeCategory
    ).map((sec) => ({
      ...sec,
      items: filteredLinks.filter((l) => l.category === sec.id),
    }));
  }, [activeCategory, filteredLinks]);

  return (
    <div className="space-y-5 mt-6">
      {/* Top Folder Hero Card */}
      <div className="bg-gradient-to-br from-slate-900 via-[#1a1033] to-slate-900 border border-purple-500/30 rounded-3xl p-4 sm:p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#AF2EBF] to-[#7C3AED] text-white flex items-center justify-center shadow-lg shadow-purple-900/40 shrink-0">
              <FolderOpen className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-white">
                  Naznet Links Hub
                </h2>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 border border-purple-400/30">
                  All App Links
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                One central folder for all Naznet web, staff, branch, store, and support links. Tap once to copy or generate a QR code.
              </p>
              {activeBaseUrl && (
                <div className="flex items-center gap-1.5 mt-1.5 max-w-lg">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-black text-emerald-300 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    {APP_DOMAIN}
                  </span>
                  <span
                    className="text-[11px] font-mono text-purple-200/90 truncate"
                    title={activeBaseUrl}
                  >
                    {activeBaseUrl}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Test Public Link Button (opens public APP_BASE_URL in a new tab; prompts Incognito check) */}
            <a
              href={ensurePublicLinkUrl(activeBaseUrl || APP_BASE_URL, '/')}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                const pubUrl = ensurePublicLinkUrl(activeBaseUrl || APP_BASE_URL, '/');
                try {
                  navigator.clipboard?.writeText(pubUrl).catch(() => {});
                } catch {}
                setBanner({
                  type: 'success',
                  text: `Opened Public Link (${pubUrl}). Copied to clipboard — paste in Incognito or another phone's Chrome/Brave browser to verify anyone can open without Google login.`,
                });
                onNotify?.('Opened Public Link in new tab (URL copied for Incognito test)');
              }}
              className="px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/40 text-emerald-200 hover:text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer"
              title="Open the public Naznet URL in a new tab (also copies URL so you can test in Incognito / another browser)"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Test Public Link</span>
            </a>

            {canManage && (
              <>
                <button
                  type="button"
                  onClick={openSyncDomainModal}
                  disabled={syncingDomain}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                  title="Update the central Naznet domain (e.g. https://www.naznet.com) for all app links"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-purple-400 ${syncingDomain ? 'animate-spin' : ''}`} />
                  <span>Sync Domain</span>
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] hover:brightness-110 text-white text-xs font-black inline-flex items-center gap-1.5 shadow-md shadow-purple-900/40 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add New Custom Link</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-3 gap-2.5 mt-4 pt-4 border-t border-white/10">
          <div className="bg-slate-950/60 border border-slate-800 rounded-2xl px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase text-slate-400">Total Links</div>
            <div className="text-lg font-black text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="bg-emerald-950/30 border border-emerald-500/20 rounded-2xl px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase text-emerald-300">Active</div>
            <div className="text-lg font-black text-emerald-400 mt-0.5">{stats.active}</div>
          </div>
          <div className="bg-amber-950/30 border border-amber-500/20 rounded-2xl px-3 py-2.5">
            <div className="text-[10px] font-bold uppercase text-amber-300">Coming Soon</div>
            <div className="text-lg font-black text-amber-400 mt-0.5">{stats.comingSoon}</div>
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
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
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

      {/* Search Bar & Category Filter Bar */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search link..."
            className="w-full pl-10 pr-9 py-2.5 bg-slate-950 border border-slate-800 focus:border-purple-500 rounded-xl text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              title="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
              activeCategory === 'all'
                ? 'bg-[#AF2EBF] text-white shadow-sm'
                : 'bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            All Folders ({links.length})
          </button>
          {NAZNET_LINK_SECTIONS.map((sec) => {
            const count = links.filter((l) => l.category === sec.id).length;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveCategory(sec.id)}
                className={`shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                  activeCategory === sec.id
                    ? 'bg-[#AF2EBF] text-white shadow-sm'
                    : 'bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {sec.title.replace(' (Play Store / App Store)', '')} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-10 text-center">
          <Loader2 className="w-7 h-7 text-purple-400 animate-spin mx-auto mb-2" />
          <p className="text-xs font-bold text-slate-300">Loading Naznet Links Hub...</p>
        </div>
      ) : filteredLinks.length === 0 ? (
        <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-10 text-center space-y-2">
          <Link2 className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-white">No links match &ldquo;{searchQuery}&rdquo;</p>
          <p className="text-xs text-slate-400">
            Try another search term or add a new custom link.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {sectionsToRender.map((section, sectionIdx) => {
            if (section.items.length === 0) return null;
            const SectionIcon = SECTION_ICONS[section.id];
            const accent = SECTION_ACCENTS[section.id];

            return (
              <div
                key={section.id}
                className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden shadow-lg"
              >
                {/* Section Header */}
                <div
                  className={`bg-gradient-to-r ${accent.headerBg} border-b px-4 py-3 flex items-center justify-between gap-3`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${accent.iconBox}`}
                    >
                      <SectionIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-black text-white truncate">
                        {sectionIdx + 1}. {section.title}
                      </h3>
                      <p className="text-[10.5px] text-slate-400 truncate">
                        {section.subtitle}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-black px-2.5 py-1 rounded-full border ${accent.badge}`}
                  >
                    {section.items.length} {section.items.length === 1 ? 'Link' : 'Links'}
                  </span>
                </div>

                {/* Links List */}
                <div className="divide-y divide-slate-800/80">
                  {section.items.map((link) => {
                    const linkAccess = classifyLinkPublicStatus(link.url, link.appPath);
                    const safePublicUrl = linkAccess.publicUrl;
                    const hasSafeUrl = isSafeHttpUrl(safePublicUrl);
                    const isComingSoon = !hasSafeUrl || link.status === 'Coming Soon';
                    const isCopied = copiedId === link.id;

                    return (
                      <div
                        key={link.id}
                        className="px-3.5 py-3 sm:px-4 sm:py-3.5 hover:bg-slate-800/40 transition"
                      >
                        {/* Compact Mobile Layout + Spacious Desktop Layout */}
                        <div className="flex items-center justify-between gap-2.5 sm:gap-4">
                          {/* Left: Public Badge + Name + Status + Truncated URL */}
                          <div className="min-w-0 flex-1">
                            {hasSafeUrl && (
                              <div className="mb-1 flex items-center gap-1.5 flex-wrap">
                                {linkAccess.isPrivatePreview ? (
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[9.5px] font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                                    Private - Will give 403 to others - Do Not Share (Auto-replaced on Copy)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[9.5px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                    Public - Anyone can open
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs sm:text-[13px] font-bold text-white truncate">
                                {link.name}
                              </span>
                              {isComingSoon ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                                  <Clock className="w-2.5 h-2.5" />
                                  Coming Soon
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                  Live
                                </span>
                              )}
                              {!link.isSystem && (
                                <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30 shrink-0">
                                  Custom
                                </span>
                              )}
                            </div>

                            {hasSafeUrl ? (
                              <p
                                className="text-[11px] font-mono text-purple-300/90 truncate mt-0.5"
                                title={safePublicUrl}
                              >
                                {formatDisplayUrl(safePublicUrl)}
                              </p>
                            ) : (
                              <p className="text-[11px] font-semibold text-amber-300/90 truncate mt-0.5">
                                {getEmptyPlaceholderText(link)}
                              </p>
                            )}

                            {link.description && hasSafeUrl && (
                              <p className="hidden sm:block text-[10.5px] text-slate-400 mt-0.5 truncate">
                                {link.description}
                              </p>
                            )}
                          </div>

                          {/* Right: Action Buttons */}
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!hasSafeUrl ? (
                              canManage ? (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(link)}
                                  className="px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{getEmptyStoreCtaLabel(link)}</span>
                                </button>
                              ) : (
                                <span className="text-[10px] font-bold text-slate-500 px-2">
                                  Pending Upload
                                </span>
                              )
                            ) : (
                              <>
                                {/* Copy Button */}
                                <button
                                  type="button"
                                  onClick={() => handleCopy(link)}
                                  className={`px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer border ${
                                    isCopied
                                      ? 'bg-emerald-600 text-white border-emerald-400'
                                      : 'bg-purple-600/20 hover:bg-purple-600 text-purple-200 hover:text-white border-purple-500/40'
                                  }`}
                                  title="Copy Public Link"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>

                                {/* QR Code Button */}
                                <button
                                  type="button"
                                  onClick={() => handleOpenQrModal(link)}
                                  className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white border border-slate-700 hover:border-indigo-400 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                  title="Generate QR Code"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  <span className="hidden md:inline">QR Code</span>
                                </button>

                                {/* Open Public Link in New Tab (uses real <a> tag instead of window.open) */}
                                <a
                                  href={safePublicUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-emerald-600 text-slate-200 hover:text-white border border-slate-700 hover:border-emerald-400 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                  title="Open Public Link in New Tab"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span className="hidden md:inline">Open</span>
                                </a>

                                {/* Edit Link Button */}
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(link)}
                                    className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                    title="Edit Link"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                    <span className="hidden lg:inline">Edit</span>
                                  </button>
                                )}
                              </>
                            )}

                            {/* Delete button for custom links */}
                            {canManage && !link.isSystem && (
                              deletingId === link.id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDelete(link)}
                                    className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-black cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingId(null)}
                                    className="px-2 py-1 rounded-lg bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setDeletingId(link.id)}
                                  className="p-1.5 rounded-xl bg-rose-950/50 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/60 transition cursor-pointer"
                                  title="Delete Custom Link"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SYNC DOMAIN MODAL */}
      {showDomainModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-slate-900 border border-purple-500/40 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-white">
                <Globe className="w-4 h-4" />
                <h3 className="text-sm font-black">Sync Naznet App Domain</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowDomainModal(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDomain} className="p-5 space-y-4 text-xs">
              {domainError && (
                <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{domainError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-200 mb-1.5">
                  Enter New Domain (e.g https://www.naznet.com)
                </label>
                <input
                  type="text"
                  required
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="https://www.naznet.com"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white font-mono text-[11.5px] placeholder-slate-500 focus:outline-none"
                />
                <p className="text-[10.5px] text-slate-400 mt-1.5 leading-relaxed">
                  All Main App, Buyer, Merchant, Staff, Support, Shop QR, Invoice, and Charges links will update instantly to this domain.
                </p>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Presets
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDomainInput(SHARED_APP_BASE_URL)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/40 text-[10.5px] font-bold text-emerald-200 cursor-pointer transition"
                  >
                    Public Shared URL (Anyone Can Open — No 403)
                  </button>
                </div>
                <p className="text-[10px] text-amber-300/90 leading-relaxed">
                  Private AI Studio preview URLs (aistudio.google.com / ais-dev-*.run.app) are blocked automatically so shared links never give Google 403 errors.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDomainModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={syncingDomain}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] hover:brightness-110 text-white font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {syncingDomain && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save & Update All Links</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD / EDIT LINK MODAL */}
      {showEditorModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-white">
                <Link2 className="w-4 h-4" />
                <h3 className="text-sm font-black">
                  {editingLink ? `Edit Link: ${editingLink.name}` : 'Add New Custom Link'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEditorModal(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="p-5 space-y-3.5 text-xs">
              {formError && (
                <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Link Name <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Google Play Store Link or Promo Landing Page"
                  className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white placeholder-slate-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Full URL (https://...)
                </label>
                <input
                  type="text"
                  value={formUrl}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setFormUrl(nextVal);
                    if (nextVal.trim() && formStatus === 'Coming Soon') {
                      setFormStatus('Active');
                    }
                  }}
                  placeholder="https://play.google.com/store/apps/details?id=..."
                  className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white font-mono text-[11.5px] placeholder-slate-500 focus:outline-none"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Leave empty to mark as &ldquo;Coming Soon&rdquo;. Only http:// or https:// URLs are allowed.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Folder Section
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as NaznetLinkCategory)}
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white font-semibold focus:outline-none"
                  >
                    {NAZNET_LINK_SECTIONS.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.title.replace(' (Play Store / App Store)', '')}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as NaznetLinkStatus)}
                    className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white font-semibold focus:outline-none"
                  >
                    <option value="Active">Active</option>
                    <option value="Coming Soon">Coming Soon</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Short note describing what this link is for..."
                  className="w-full px-3 py-2.5 bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-xl text-white placeholder-slate-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditorModal(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] hover:brightness-110 text-white font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {savingForm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingLink ? 'Save Link Changes' : 'Save Custom Link'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR CODE GENERATOR MODAL */}
      {qrModalLink && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-purple-500/40 rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className="bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-white min-w-0">
                <QrCode className="w-4 h-4 shrink-0" />
                <h3 className="text-sm font-black truncate">{qrModalLink.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setQrModalLink(null)}
                className="text-white/80 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 text-center space-y-4">
              <div className="bg-white rounded-2xl p-4 inline-flex items-center justify-center shadow-lg mx-auto min-w-[230px] min-h-[230px]">
                {qrLoading || !qrDataUrl ? (
                  <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
                ) : (
                  <img
                    src={qrDataUrl}
                    alt={`QR Code for ${qrModalLink.name}`}
                    className="w-52 h-52 object-contain"
                  />
                )}
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-[11px] font-mono text-purple-300 break-all">
                {qrModalLink.url}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(qrModalLink)}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedId === qrModalLink.id ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  disabled={!qrDataUrl}
                  className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#AF2EBF] to-[#7C3AED] hover:brightness-110 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  <span>Download QR</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
