import React, { useState, useEffect } from 'react';
import {
  Globe2,
  Building2,
  Factory,
  Store,
  Sprout,
  Search,
  CheckCircle2,
  XCircle,
  Edit2,
  Plus,
  RefreshCw,
  AlertTriangle,
  X,
  MapPin,
  Database,
  ShieldCheck,
  Eye,
  EyeOff,
  FileCheck2,
  User,
  Shield,
  Upload,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  NIGERIA_STATES_ALL,
  DirectoryCategory,
  BUSINESS_CATEGORY_LABELS,
  getBusinessTypesForCategory,
  getMarketsForStateCatalog,
} from '../../data/nigeriaDirectoryCatalog';
import {
  DirectoryBusiness,
  DirectoryMarket,
  authenticatePocketBaseDirectoryAdmin,
  ensureDirectoryCollectionsInPocketBase,
  fetchDirectoryBusinessesFromPocketBase,
  fetchMarketsPageFromPocketBase,
  updateDirectoryBusinessInPocketBase,
  updateShopCacVerificationInPocketBase,
  createDirectoryBusinessInPocketBase,
  createMarketInPocketBase,
  toggleMarketActiveInPocketBase,
  seedDirectoryAndMarketsInPocketBase,
} from '../../lib/nigeriaDirectory';
import {
  compressImageToSmallDataUrl,
  getFullUrl,
  getThumbnailUrl,
  invalidateCachePrefix,
} from '../../lib/imageOptimization';
import { CLOUDINARY_SHOPS_FOLDER, uploadImageToCloudinary } from '../../lib/cloudinary';
import { useDebounce } from '../../hooks/useDebounce';

interface DirectoryManagementProps {
  onShowToast?: (msg: string) => void;
}

const ITEMS_PER_PAGE = 20;

export const DirectoryManagement: React.FC<DirectoryManagementProps> = ({ onShowToast }) => {
  const [subTab, setSubTab] = useState<'pending' | 'all' | 'markets'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DirectoryCategory>('all');
  const [stateFilter, setStateFilter] = useState<string>('All States');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebounce(searchQuery, 500);

  const [businesses, setBusinesses] = useState<DirectoryBusiness[]>([]);
  const [businessesPage, setBusinessesPage] = useState(1);

  const [markets, setMarkets] = useState<DirectoryMarket[]>([]);
  const [marketsPage, setMarketsPage] = useState(1);
  const [marketsTotalItems, setMarketsTotalItems] = useState(0);
  const [marketsTotalPages, setMarketsTotalPages] = useState(1);
  const [isLoadingMarkets, setIsLoadingMarkets] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);
  const [seedProgressText, setSeedProgressText] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // PocketBase Admin Auth panel (shown only when PocketBase requires superuser auth to auto-create missing collections)
  const [needsPbAdminSetup, setNeedsPbAdminSetup] = useState(false);
  const [pbAdminEmail, setPbAdminEmail] = useState('');
  const [pbAdminPassword, setPbAdminPassword] = useState('');
  const [showPbPassword, setShowPbPassword] = useState(false);
  const [isSettingUpPb, setIsSettingUpPb] = useState(false);

  // Edit Business Modal
  const [editingBiz, setEditingBiz] = useState<DirectoryBusiness | null>(null);
  const [docPreviewBiz, setDocPreviewBiz] = useState<DirectoryBusiness | null>(null);
  const [isUpdatingCac, setIsUpdatingCac] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<DirectoryCategory>('market');
  const [editType, setEditType] = useState('');
  const [editState, setEditState] = useState('FCT Abuja');
  const [editCity, setEditCity] = useState('');
  const [editMarketName, setEditMarketName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCacNumber, setEditCacNumber] = useState('');
  const [editPriceRange, setEditPriceRange] = useState('');
  const [editLogoUrl, setEditLogoUrl] = useState('');
  const [isUploadingEditLogo, setIsUploadingEditLogo] = useState(false);
  const [editVerified, setEditVerified] = useState(true);
  const [editActive, setEditActive] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Add New Business Modal
  const [showAddBizModal, setShowAddBizModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<DirectoryCategory>('company');
  const [newType, setNewType] = useState(getBusinessTypesForCategory('company')[0]);
  const [newState, setNewState] = useState('Kano');
  const [newCity, setNewCity] = useState('');
  const [newMarketName, setNewMarketName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCacNumber, setNewCacNumber] = useState('');
  const [newPriceRange, setNewPriceRange] = useState('');
  const [newLogoUrl, setNewLogoUrl] = useState('');
  const [isUploadingNewLogo, setIsUploadingNewLogo] = useState(false);

  // Add New Market Modal
  const [showAddMarketModal, setShowAddMarketModal] = useState(false);
  const [newMktName, setNewMktName] = useState('');
  const [newMktState, setNewMktState] = useState('Kano');
  const [newMktCity, setNewMktCity] = useState('');
  const [newMktType, setNewMktType] = useState<'Major Market' | 'Regional Market' | 'Local Market'>('Major Market');

  const notify = (msg: string) => {
    setActionSuccess(msg);
    setTimeout(() => setActionSuccess((prev) => (prev === msg ? null : prev)), 5000);
    if (onShowToast) onShowToast(msg);
  };

  const loadMarketsPage = async (
    page = marketsPage,
    forceRefresh = false,
    stateOverride = stateFilter,
    searchOverride = debouncedSearchQuery
  ) => {
    setIsLoadingMarkets(true);
    try {
      const mktRes = await fetchMarketsPageFromPocketBase({
        page,
        perPage: ITEMS_PER_PAGE,
        state: stateOverride,
        search: searchOverride,
        includeInactive: true,
        forceRefresh,
      });
      setMarkets(mktRes.markets);
      setMarketsTotalItems(mktRes.totalItems);
      setMarketsTotalPages(mktRes.totalPages);
    } finally {
      setIsLoadingMarkets(false);
    }
  };

  const loadAll = async (forceRefresh = false) => {
    setIsLoading(true);
    setActionError(null);
    if (forceRefresh) {
      invalidateCachePrefix('directory_');
      invalidateCachePrefix('markets_');
      invalidateCachePrefix('market_pb_');
    }
    const [bizRes, mktRes] = await Promise.all([
      fetchDirectoryBusinessesFromPocketBase({ includePending: true, forceRefresh }),
      fetchMarketsPageFromPocketBase({
        page: marketsPage,
        perPage: ITEMS_PER_PAGE,
        state: stateFilter,
        search: debouncedSearchQuery,
        includeInactive: true,
        forceRefresh,
      }),
    ]);
    setBusinesses(bizRes.businesses);
    setMarkets(mktRes.markets);
    setMarketsTotalItems(mktRes.totalItems);
    setMarketsTotalPages(mktRes.totalPages);
    setIsLoading(false);
  };

  // Cache-first on mount (5-minute TTL — does NOT refetch on every page open)
  useEffect(() => {
    void loadAll(false);
  }, []);

  // Reset pagination when filters or 500ms-debounced search change
  useEffect(() => {
    setMarketsPage(1);
    setBusinessesPage(1);
  }, [stateFilter, categoryFilter, subTab, debouncedSearchQuery]);

  // Fetch only the active 20-item markets page (cached for 5 min per page/filter/search)
  useEffect(() => {
    void loadMarketsPage(marketsPage, false, stateFilter, debouncedSearchQuery);
  }, [marketsPage, stateFilter, debouncedSearchQuery]);

  const openEditModal = (biz: DirectoryBusiness) => {
    setEditingBiz(biz);
    setEditName(biz.name);
    setEditCategory(biz.business_category);
    setEditType(biz.business_type);
    setEditState(biz.state || 'FCT Abuja');
    setEditCity(biz.city || '');
    setEditMarketName(biz.market_name || '');
    setEditPhone(biz.phone || '');
    setEditCacNumber(biz.cac_rc_number || '');
    setEditPriceRange(biz.price_range || '');
    setEditLogoUrl(biz.logo_url || '');
    setEditVerified(biz.is_verified);
    setEditActive(biz.is_active);
  };

  const handleBusinessPhotoUpload = async (
    file: File | undefined,
    mode: 'new' | 'edit'
  ) => {
    if (!file) return;
    if (mode === 'new') setIsUploadingNewLogo(true);
    else setIsUploadingEditLogo(true);
    setActionError(null);

    try {
      let uploadedUrl = '';
      try {
        uploadedUrl = await uploadImageToCloudinary(file, {
          folder: CLOUDINARY_SHOPS_FOLDER,
        });
      } catch {
        uploadedUrl = await compressImageToSmallDataUrl(file);
      }

      if (mode === 'new') setNewLogoUrl(uploadedUrl);
      else setEditLogoUrl(uploadedUrl);
      notify('Business photo uploaded to Cloudinary');
    } catch {
      setActionError('Could not process image. Please try another photo.');
    } finally {
      if (mode === 'new') setIsUploadingNewLogo(false);
      else setIsUploadingEditLogo(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBiz || isSavingEdit) return;
    setIsSavingEdit(true);
    setActionError(null);

    const res = await updateDirectoryBusinessInPocketBase(
      editingBiz.id,
      {
        name: editName.trim(),
        business_category: editCategory,
        business_type: editType.trim(),
        state: editState,
        city: editCity.trim(),
        market_name: editCategory === 'market' ? editMarketName.trim() || null : null,
        phone: editPhone.trim() || null,
        cac_number: editCacNumber.trim() || null,
        price_range: editPriceRange.trim() || null,
        logo_url: editLogoUrl.trim() || null,
        photos: editLogoUrl.trim() ? [editLogoUrl.trim()] : [],
        is_verified: editVerified,
        is_active: editActive,
      },
      editingBiz.shop_id,
      editingBiz.owner_id
    );

    setIsSavingEdit(false);
    if (res.success) {
      setEditingBiz(null);
      notify(`Updated ${editName.trim()} in PocketBase`);
      await loadAll(true);
    } else {
      if (res.needsPbAdminAuth) setNeedsPbAdminSetup(true);
      setActionError(res.error || 'Failed to update business in PocketBase');
    }
  };

  const handleApproveReject = async (biz: DirectoryBusiness, approve: boolean) => {
    setActionError(null);
    const res = await updateDirectoryBusinessInPocketBase(
      biz.id,
      {
        status: approve ? 'approved' : 'rejected',
        is_verified: approve,
        is_active: approve,
      },
      biz.shop_id,
      biz.owner_id
    );

    if (res.success) {
      notify(approve ? `Approved: ${biz.name}` : `Rejected: ${biz.name}`);
      await loadAll(true);
    } else {
      if (res.needsPbAdminAuth) setNeedsPbAdminSetup(true);
      setActionError(res.error || 'Action failed');
    }
  };

  const handleToggleCac = async (biz: DirectoryBusiness, verified: boolean) => {
    if (!biz.shop_id || isUpdatingCac) return;
    setIsUpdatingCac(true);
    setActionError(null);
    const res = await updateShopCacVerificationInPocketBase(biz.shop_id, verified);
    setIsUpdatingCac(false);

    if (res.success) {
      setDocPreviewBiz((prev) =>
        prev && prev.id === biz.id ? { ...prev, cac_verified: verified } : prev
      );
      notify(
        verified
          ? `CAC Certificate Verified for ${biz.name}`
          : `CAC Certificate marked unverified for ${biz.name}`
      );
      await loadAll(true);
    } else {
      setActionError(res.error || 'Failed to update CAC verification');
    }
  };

  const handleAddBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setIsSavingEdit(true);
    setActionError(null);

    const res = await createDirectoryBusinessInPocketBase({
      name: newName.trim(),
      business_category: newCategory,
      business_type: newType,
      state: newState,
      city: newCity.trim(),
      market_name: newCategory === 'market' ? newMarketName.trim() : undefined,
      phone: newPhone.trim(),
      cac_number: newCacNumber.trim() || undefined,
      price_range: newPriceRange.trim(),
      logo_url: newLogoUrl.trim() || undefined,
      photos: newLogoUrl.trim() ? [newLogoUrl.trim()] : [],
      is_verified: true,
      is_active: true,
      status: 'approved',
    });

    setIsSavingEdit(false);
    if (res.success) {
      setShowAddBizModal(false);
      setNewName('');
      setNewCity('');
      setNewPhone('');
      setNewCacNumber('');
      setNewPriceRange('');
      setNewLogoUrl('');
      notify(`Added ${newName.trim()} to PocketBase directory_businesses`);
      await loadAll(true);
    } else {
      if (res.needsPbAdminAuth) setNeedsPbAdminSetup(true);
      setActionError(res.error || 'Failed to add business to PocketBase');
    }
  };

  const handleAddMarket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMktName.trim()) return;
    setIsSavingEdit(true);
    setActionError(null);

    const res = await createMarketInPocketBase({
      name: newMktName.trim(),
      state: newMktState,
      city: newMktCity.trim() || newMktState,
      type: newMktType,
    });

    setIsSavingEdit(false);
    if (res.success) {
      setShowAddMarketModal(false);
      setNewMktName('');
      setNewMktCity('');
      notify(`Added Market: ${newMktName.trim()} to PocketBase`);
      await loadAll(true);
    } else {
      if (res.needsPbAdminAuth) setNeedsPbAdminSetup(true);
      setActionError(res.error || 'Failed to add market to PocketBase');
    }
  };

  const handleSeedAllToPocketBase = async (adminTokenOverride?: string | null) => {
    setIsSeeding(true);
    setActionError(null);
    setSeedProgressText('Preparing PocketBase collections...');
    const res = await seedDirectoryAndMarketsInPocketBase({
      adminToken: adminTokenOverride,
      onProgress: (txt) => setSeedProgressText(txt),
    });
    setIsSeeding(false);
    setSeedProgressText(null);

    if (res.success) {
      setNeedsPbAdminSetup(false);
      notify(
        `Seeded ${res.marketsSeeded} Nigerian markets & ${res.shopsSeeded} existing shops into PocketBase!`
      );
      await loadAll(true);
    } else {
      if (res.needsPbAdminAuth) setNeedsPbAdminSetup(true);
      setActionError(res.error || 'Failed to seed PocketBase collections');
    }
  };

  const handleCreateCollectionsAndSeed = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSettingUpPb(true);
    setActionError(null);

    const authRes = await authenticatePocketBaseDirectoryAdmin(pbAdminEmail, pbAdminPassword);
    if (!authRes.success || !authRes.token) {
      setIsSettingUpPb(false);
      setActionError(authRes.error || 'PocketBase Admin sign-in failed.');
      return;
    }

    const ensureRes = await ensureDirectoryCollectionsInPocketBase(authRes.token);
    if (!ensureRes.success) {
      setIsSettingUpPb(false);
      setActionError(ensureRes.error || 'Failed to create PocketBase collections.');
      return;
    }

    setIsSettingUpPb(false);
    setNeedsPbAdminSetup(false);
    await handleSeedAllToPocketBase(authRes.token);
  };

  const pendingCount = businesses.filter((b) => b.status === 'pending').length;

  const filteredBusinesses = businesses
    .filter((b) => (subTab === 'pending' ? b.status === 'pending' : true))
    .filter((b) => categoryFilter === 'all' || b.business_category === categoryFilter)
    .filter((b) => stateFilter === 'All States' || b.state === stateFilter)
    .filter((b) => {
      if (!debouncedSearchQuery.trim()) return true;
      const q = debouncedSearchQuery.toLowerCase().trim();
      return (
        b.name.toLowerCase().includes(q) ||
        b.business_type.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q) ||
        (b.city || '').toLowerCase().includes(q) ||
        (b.market_name || '').toLowerCase().includes(q)
      );
    });

  const businessesTotalPages = Math.max(1, Math.ceil(filteredBusinesses.length / ITEMS_PER_PAGE));
  const safeBusinessesPage = Math.min(businessesPage, businessesTotalPages);
  const paginatedBusinesses = filteredBusinesses.slice(
    (safeBusinessesPage - 1) * ITEMS_PER_PAGE,
    safeBusinessesPage * ITEMS_PER_PAGE
  );

  return (
    <div className="space-y-5 mt-6">
      {/* Header Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#ff6b00]" />
              <span>Explore Nigeria Directory Management</span>
            </h3>
            <p className="text-xs text-slate-400">
              Approve / Reject Companies, Factories, Market Shops &amp; Farms across all 36 States + FCT (PocketBase)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSeedAllToPocketBase()}
              disabled={isSeeding}
              className="px-3 py-1.5 bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 border border-indigo-500/40 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{isSeeding ? seedProgressText || 'Seeding...' : 'Seed Markets & Existing Shops'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddBizModal(true)}
              className="px-3 py-1.5 bg-gradient-to-r from-[#ff6b00] to-purple-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Business</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddMarketModal(true)}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              <span>Add Market</span>
            </button>
            <button
              type="button"
              onClick={() => loadAll(true)}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Status Feedback */}
        {actionSuccess && (
          <div className="p-3 bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 rounded-xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {actionError && (
          <div className="p-3.5 bg-rose-950/50 border border-rose-800/70 text-rose-200 rounded-2xl text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-rose-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* PocketBase Auto-Setup Panel (only appears if PocketBase needs Superuser login to create missing collections) */}
        {needsPbAdminSetup && (
          <form
            onSubmit={handleCreateCollectionsAndSeed}
            className="p-4 bg-slate-950/80 border border-indigo-500/40 rounded-2xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-indigo-300">
                <Shield className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>
                  Create Missing PocketBase Collections (<code>directory_businesses</code> &amp; <code>markets</code>)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setNeedsPbAdminSetup(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Enter your PocketBase Superuser email &amp; password once to automatically create <code>directory_businesses</code> and <code>markets</code> in PocketBase and seed all 264 Nigerian Markets.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="email"
                value={pbAdminEmail}
                onChange={(e) => setPbAdminEmail(e.target.value)}
                placeholder="PocketBase Admin Email"
                required
                className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs outline-none focus:border-indigo-500"
              />
              <div className="relative">
                <input
                  type={showPbPassword ? 'text' : 'password'}
                  value={pbAdminPassword}
                  onChange={(e) => setPbAdminPassword(e.target.value)}
                  placeholder="PocketBase Admin Password"
                  required
                  className="w-full px-3 py-2 pr-9 bg-slate-900 border border-slate-700 rounded-xl text-white text-xs outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPbPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  {showPbPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={isSettingUpPb || isSeeding}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-black text-xs cursor-pointer disabled:opacity-50"
              >
                {isSettingUpPb ? 'Creating Collections...' : 'Create & Seed in PocketBase'}
              </button>
            </div>
          </form>
        )}

        {/* Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setSubTab('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
              subTab === 'all' ? 'bg-purple-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            All Businesses ({businesses.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('pending')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition inline-flex items-center gap-1.5 ${
              subTab === 'pending' ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <span>Pending Approvals</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-black/30 text-amber-200">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('markets')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
              subTab === 'markets' ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            Nigerian Markets Catalog ({marketsTotalItems || markets.length})
          </button>
        </div>

        {/* Filter Row */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={subTab === 'markets' ? 'Search market or city...' : 'Search business, type, state...'}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white focus:outline-none focus:border-purple-500"
            />
          </div>

          {subTab !== 'markets' && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as any)}
              className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white font-bold"
            >
              <option value="all">All Categories</option>
              <option value="company">Company</option>
              <option value="factory">Factory</option>
              <option value="market">Market Shop</option>
              <option value="farm">Farm</option>
            </select>
          )}

          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white font-bold"
          >
            <option value="All States">All States (36 + FCT)</option>
            {NIGERIA_STATES_ALL.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        {/* Table Content */}
        {subTab !== 'markets' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-3 rounded-l-xl">Business Name</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">State / City / Market</th>
                  <th className="py-2.5 px-3">CAC &amp; Photos</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 rounded-r-xl text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {paginatedBusinesses.map((biz) => {
                  const CatIcon =
                    biz.business_category === 'company'
                      ? Building2
                      : biz.business_category === 'factory'
                      ? Factory
                      : biz.business_category === 'farm'
                      ? Sprout
                      : Store;
                  return (
                    <tr key={biz.id} className="hover:bg-slate-800/40">
                      <td className="py-3 px-3 font-bold text-white">
                        <div className="flex items-center gap-2">
                          <span>{biz.name}</span>
                          {biz.is_verified && (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          )}
                        </div>
                        {biz.phone && (
                          <span className="text-[10px] font-mono text-slate-400 block">
                            {biz.phone}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30">
                          <CatIcon className="w-3 h-3" />
                          <span>{BUSINESS_CATEGORY_LABELS[biz.business_category]}</span>
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-200 font-semibold">{biz.business_type}</td>
                      <td className="py-3 px-3 text-slate-300">
                        <div className="font-bold text-amber-300">{biz.state}</div>
                        <div className="text-[10px] text-slate-400">
                          {[biz.market_name, biz.city].filter(Boolean).join(' • ') || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {biz.shop_id || biz.cac_rc_number || biz.logo_url ? (
                          <div className="flex flex-col items-start gap-1">
                            {biz.cac_verified ? (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                CAC Verified
                              </span>
                            ) : biz.cac_certificate_url || biz.cac_rc_number ? (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                {biz.cac_rc_number ? `CAC: ${biz.cac_rc_number}` : 'CAC Pending'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-slate-800 text-slate-400">
                                No CAC
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setDocPreviewBiz(biz)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-600/20 hover:bg-purple-600 text-purple-200 hover:text-white border border-purple-500/30 text-[10px] font-bold cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Inspect CAC</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-500">Directory Listing</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {biz.status === 'approved' && biz.is_active ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Approved
                          </span>
                        ) : biz.status === 'rejected' ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                            Rejected
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {biz.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleApproveReject(biz, true)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600/25 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                          )}
                          {biz.status !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => handleApproveReject(biz, false)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Reject</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(biz)}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredBusinesses.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      No directory businesses match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {businessesTotalPages > 1 && (
              <div className="flex items-center justify-between pt-3 px-1 text-xs text-slate-400">
                <span>
                  Showing {(safeBusinessesPage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(safeBusinessesPage * ITEMS_PER_PAGE, filteredBusinesses.length)} of{' '}
                  {filteredBusinesses.length} businesses (20/page)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeBusinessesPage <= 1}
                    onClick={() => setBusinessesPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <span className="px-2 font-mono font-bold text-slate-200">
                    {safeBusinessesPage} / {businessesTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeBusinessesPage >= businessesTotalPages}
                    onClick={() => setBusinessesPage((p) => Math.min(businessesTotalPages, p + 1))}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-slate-800/60 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3 rounded-l-xl">Market Name</th>
                    <th className="py-2.5 px-3">State</th>
                    <th className="py-2.5 px-3">City / LGA</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 rounded-r-xl text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {isLoadingMarkets ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        <Loader2 className="w-4 h-4 animate-spin inline mr-2" />
                        Loading page {marketsPage}...
                      </td>
                    </tr>
                  ) : markets.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        No markets match this filter.
                      </td>
                    </tr>
                  ) : (
                    markets.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-bold text-white">{m.name}</td>
                        <td className="py-2.5 px-3 text-amber-300 font-semibold">{m.state}</td>
                        <td className="py-2.5 px-3 text-slate-300">{m.city}</td>
                        <td className="py-2.5 px-3 text-slate-400">{m.type}</td>
                        <td className="py-2.5 px-3 text-right">
                          {!m.id.startsWith('cat_mkt_') ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await toggleMarketActiveInPocketBase(m.id, !m.is_active);
                                await loadMarketsPage(marketsPage, true);
                              }}
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                                m.is_active
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-700 text-slate-400'
                              }`}
                            >
                              {m.is_active ? 'Active' : 'Hidden'}
                            </button>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-300">
                              Catalog
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Markets Pagination Bar (20 items per page) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs text-slate-400">
              <span>
                {marketsTotalItems > 0
                  ? `Showing ${(marketsPage - 1) * ITEMS_PER_PAGE + 1}–${Math.min(
                      marketsPage * ITEMS_PER_PAGE,
                      marketsTotalItems
                    )} of ${marketsTotalItems} markets (20/page)`
                  : '0 markets'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={marketsPage <= 1 || isLoadingMarkets}
                  onClick={() => setMarketsPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="px-2 font-mono font-bold text-slate-200">
                  Page {marketsPage} of {marketsTotalPages}
                </span>
                <button
                  type="button"
                  disabled={marketsPage >= marketsTotalPages || isLoadingMarkets}
                  onClick={() => setMarketsPage((p) => Math.min(marketsTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* EDIT BUSINESS MODAL */}
      {editingBiz && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEdit}
            className="bg-[#0F0826] border border-purple-700/50 rounded-3xl p-6 w-full max-w-md space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-black text-white">Edit Business Type &amp; State</h3>
              <button type="button" onClick={() => setEditingBiz(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Business Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => {
                    const cat = e.target.value as DirectoryCategory;
                    setEditCategory(cat);
                    setEditType(getBusinessTypesForCategory(cat)[0]);
                  }}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  <option value="company">Company</option>
                  <option value="factory">Factory</option>
                  <option value="market">Market Shop</option>
                  <option value="farm">Farm</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Type</label>
                <select
                  value={editType}
                  onChange={(e) => setEditType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  {getBusinessTypesForCategory(editCategory).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                  {!getBusinessTypesForCategory(editCategory).includes(editType) && editType && (
                    <option value={editType}>{editType}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">State</label>
                <select
                  value={editState}
                  onChange={(e) => setEditState(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">City / LGA</label>
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                />
              </div>
            </div>

            {editCategory === 'market' && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Market Name</label>
                <input
                  type="text"
                  list="edit-markets-list"
                  value={editMarketName}
                  onChange={(e) => setEditMarketName(e.target.value)}
                  placeholder="e.g. Sabon Gari Market"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                />
                <datalist id="edit-markets-list">
                  {getMarketsForStateCatalog(editState).map((m) => (
                    <option key={m.name} value={m.name} />
                  ))}
                </datalist>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Phone</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">CAC Number</label>
                <input
                  type="text"
                  value={editCacNumber}
                  onChange={(e) => setEditCacNumber(e.target.value)}
                  placeholder="e.g. RC123456"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Price Range</label>
              <input
                type="text"
                value={editPriceRange}
                onChange={(e) => setEditPriceRange(e.target.value)}
                placeholder="e.g. ₦300 - ₦5,000"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                Business Logo / Photo
              </label>
              <div className="flex items-center gap-3">
                {editLogoUrl ? (
                  <img
                    src={getThumbnailUrl(editLogoUrl)}
                    alt="Business logo"
                    className="w-11 h-11 rounded-xl object-cover border border-purple-500/40 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-slate-900 border border-dashed border-slate-700 flex items-center justify-center text-slate-500 shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <label className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-purple-500/40 hover:border-purple-400 text-purple-200 font-bold flex items-center justify-center gap-2 cursor-pointer transition">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={isUploadingEditLogo}
                    onChange={(ev) => {
                      const file = ev.target.files?.[0];
                      ev.target.value = '';
                      handleBusinessPhotoUpload(file, 'edit');
                    }}
                  />
                  {isUploadingEditLogo ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                      <span className="text-amber-300">Optimizing image...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>{editLogoUrl ? 'Change Photo' : 'Upload Business Photo'}</span>
                    </>
                  )}
                </label>
                {editLogoUrl && !isUploadingEditLogo && (
                  <button
                    type="button"
                    onClick={() => setEditLogoUrl('')}
                    className="px-2 py-1.5 rounded-lg bg-slate-800 text-rose-300 hover:text-rose-200 text-[10px] font-bold"
                  >
                    Clear
                  </button>
                )}
              </div>
              {isUploadingEditLogo && (
                <p className="text-[10px] font-semibold text-amber-300 mt-1 animate-pulse">
                  Optimizing image...
                </p>
              )}
            </div>

            <div className="flex items-center gap-4 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={editVerified}
                  onChange={(e) => setEditVerified(e.target.checked)}
                />
                <span>Verified Badge</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                />
                <span>Active in Explore</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingBiz(null)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl font-black cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD NEW BUSINESS MODAL */}
      {showAddBizModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleAddBusiness}
            className="bg-[#0F0826] border border-purple-700/50 rounded-3xl p-6 w-full max-w-md space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-black text-white">Add Business to Explore Nigeria</h3>
              <button type="button" onClick={() => setShowAddBizModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Business Name *</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Kano Golden Rice Mills"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => {
                    const cat = e.target.value as DirectoryCategory;
                    setNewCategory(cat);
                    setNewType(getBusinessTypesForCategory(cat)[0]);
                  }}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  <option value="company">Company</option>
                  <option value="factory">Factory</option>
                  <option value="market">Market Shop</option>
                  <option value="farm">Farm</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Business Type</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  {getBusinessTypesForCategory(newCategory).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">State</label>
                <select
                  value={newState}
                  onChange={(e) => setNewState(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">City / Area / LGA</label>
                <input
                  type="text"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  placeholder="e.g. Fagge, Kano"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                />
              </div>
            </div>

            {newCategory === 'market' && (
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Market Name</label>
                <input
                  type="text"
                  list="new-markets-list"
                  value={newMarketName}
                  onChange={(e) => setNewMarketName(e.target.value)}
                  placeholder="Select or enter market"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                />
                <datalist id="new-markets-list">
                  {getMarketsForStateCatalog(newState).map((m) => (
                    <option key={m.name} value={m.name} />
                  ))}
                </datalist>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Phone</label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="080XXXXXXXX"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">CAC Number</label>
                <input
                  type="text"
                  value={newCacNumber}
                  onChange={(e) => setNewCacNumber(e.target.value)}
                  placeholder="e.g. RC123456"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Price Range</label>
              <input
                type="text"
                value={newPriceRange}
                onChange={(e) => setNewPriceRange(e.target.value)}
                placeholder="e.g. ₦250 - ₦65,000"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                Business Logo / Photo
              </label>
              <div className="flex items-center gap-3">
                {newLogoUrl ? (
                  <img
                    src={getThumbnailUrl(newLogoUrl)}
                    alt="Business preview"
                    className="w-11 h-11 rounded-xl object-cover border border-purple-500/40 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-slate-900 border border-dashed border-slate-700 flex items-center justify-center text-slate-500 shrink-0">
                    <Building2 className="w-5 h-5" />
                  </div>
                )}
                <label className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-purple-500/40 hover:border-purple-400 text-purple-200 font-bold flex items-center justify-center gap-2 cursor-pointer transition">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={isUploadingNewLogo}
                    onChange={(ev) => {
                      const file = ev.target.files?.[0];
                      ev.target.value = '';
                      handleBusinessPhotoUpload(file, 'new');
                    }}
                  />
                  {isUploadingNewLogo ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                      <span className="text-amber-300">Optimizing image...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-3.5 h-3.5" />
                      <span>{newLogoUrl ? 'Change Photo' : 'Upload Business Photo'}</span>
                    </>
                  )}
                </label>
                {newLogoUrl && !isUploadingNewLogo && (
                  <button
                    type="button"
                    onClick={() => setNewLogoUrl('')}
                    className="px-2 py-1.5 rounded-lg bg-slate-800 text-rose-300 hover:text-rose-200 text-[10px] font-bold"
                  >
                    Clear
                  </button>
                )}
              </div>
              {isUploadingNewLogo && (
                <p className="text-[10px] font-semibold text-amber-300 mt-1 animate-pulse">
                  Optimizing image...
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddBizModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 bg-gradient-to-r from-[#ff6b00] to-purple-600 text-white rounded-xl font-black cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? 'Saving...' : 'Publish to Directory'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD NEW MARKET MODAL */}
      {showAddMarketModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddMarket}
            className="bg-[#0F0826] border border-blue-700/50 rounded-3xl p-6 w-full max-w-md space-y-3.5 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-black text-white">Add Nigerian Market</h3>
              <button type="button" onClick={() => setShowAddMarketModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Market Name *</label>
              <input
                type="text"
                value={newMktName}
                onChange={(e) => setNewMktName(e.target.value)}
                placeholder="e.g. Dawanau Market"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">State</label>
                <select
                  value={newMktState}
                  onChange={(e) => setNewMktState(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                >
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">City / Town</label>
                <input
                  type="text"
                  value={newMktCity}
                  onChange={(e) => setNewMktCity(e.target.value)}
                  placeholder="e.g. Kano"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Market Size / Type</label>
              <select
                value={newMktType}
                onChange={(e) => setNewMktType(e.target.value as any)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white"
              >
                <option value="Major Market">Major Market</option>
                <option value="Regional Market">Regional Market</option>
                <option value="Local Market">Local Market</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddMarketModal(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-black cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? 'Saving...' : 'Save Market'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SHOP 3-PHOTO & CAC VERIFICATION MODAL */}
      {docPreviewBiz && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-[#0F0826] border border-purple-700/50 rounded-3xl p-5 w-full max-w-2xl space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#ff6b00]" />
                  <span>{docPreviewBiz.name} — Shop Photos &amp; CAC Verification</span>
                </h3>
                <p className="text-[11px] text-slate-400">
                  {docPreviewBiz.owner_name ? `Owner: ${docPreviewBiz.owner_name} • ` : ''}
                  {docPreviewBiz.market_name || docPreviewBiz.state}
                  {docPreviewBiz.stall_number ? ` • Stall ${docPreviewBiz.stall_number}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDocPreviewBiz(null)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5 space-y-2 text-center">
                <div className="h-36 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                  {docPreviewBiz.logo_url ? (
                    <img src={getFullUrl(docPreviewBiz.logo_url)} alt="Shop Logo" decoding="async" className="w-full h-full object-contain" />
                  ) : (
                    <Store className="w-7 h-7 text-slate-600" />
                  )}
                </div>
                <span className="text-[11px] font-bold text-slate-300 block">1. Shop Logo</span>
              </div>

              <div className="bg-slate-950 border-2 border-[#ff6b00]/60 rounded-2xl p-2.5 space-y-2 text-center">
                <div className="h-36 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                  {docPreviewBiz.owner_photo_url ? (
                    <img src={getFullUrl(docPreviewBiz.owner_photo_url)} alt="Shop Owner" decoding="async" className="w-full h-full object-contain" />
                  ) : (
                    <User className="w-7 h-7 text-slate-600" />
                  )}
                </div>
                <span className="text-[11px] font-bold text-orange-300 block">2. Shop Owner Photo</span>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-2.5 space-y-2 text-center">
                <div className="h-36 rounded-xl overflow-hidden bg-slate-900 flex items-center justify-center">
                  {docPreviewBiz.cac_certificate_url ? (
                    <img src={getFullUrl(docPreviewBiz.cac_certificate_url)} alt="CAC Certificate" decoding="async" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      {docPreviewBiz.cac_rc_number ? `CAC: ${docPreviewBiz.cac_rc_number}` : 'CAC Not Uploaded Yet'}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-bold text-slate-300 block">3. CAC Certificate</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <div>
                {docPreviewBiz.cac_verified ? (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    CAC Verified
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    Pending CAC Verification
                  </span>
                )}
              </div>

              {docPreviewBiz.shop_id && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isUpdatingCac}
                    onClick={() => handleToggleCac(docPreviewBiz, false)}
                    className="px-3 py-2 rounded-xl bg-rose-600/25 hover:bg-rose-600 text-rose-200 hover:text-white border border-rose-500/40 font-bold cursor-pointer disabled:opacity-50"
                  >
                    Reject / Revoke CAC
                  </button>
                  <button
                    type="button"
                    disabled={isUpdatingCac}
                    onClick={() => handleToggleCac(docPreviewBiz, true)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer disabled:opacity-50"
                  >
                    {isUpdatingCac ? 'Saving...' : 'Approve / Verify CAC'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
