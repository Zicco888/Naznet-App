import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import {
  ArrowLeft,
  Building2,
  Factory,
  Store,
  Sprout,
  Search,
  MapPin,
  Star,
  CheckCircle2,
  Phone,
  ShoppingBag,
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  Package,
  RefreshCw,
  Tag,
  Globe2,
  ShieldCheck,
} from 'lucide-react';
import {
  COMPANY_TYPES,
  FACTORY_TYPES,
  FARM_TYPES,
  NIGERIA_STATES_ALL,
  NIGERIA_MARKETS_CATALOG,
  MARKET_SHOP_CATEGORIES,
  DirectoryCategory,
} from '../../data/nigeriaDirectoryCatalog';
import {
  DirectoryBusiness,
  DirectoryMarket,
  fetchDirectoryBusinessesFromSupabase,
  fetchMarketsPageFromPocketBase,
  setDirectoryRegistrationPrefill,
  setSingleShopTarget,
  setExploreSavedStep,
  consumeExploreSavedStep,
} from '../../lib/nigeriaDirectory';
import {
  normalizeBusinessCategory,
  getBusinessCategoryTheme,
  getProfileScreenForCategory,
  formatRcNumberDisplay,
} from '../../lib/businessCategories';
import {
  CACHE_TTL_5_MIN_MS,
  getThumbnailImageUrl,
  handleOptimizedImageError,
  getCachedValue,
  setCachedValue,
} from '../../lib/imageOptimization';
import { useDebounce } from '../../hooks/useDebounce';

type ExploreStep =
  | { view: 'home' }
  | { view: 'companies_types' }
  | { view: 'companies_list'; typeName: string }
  | { view: 'factories_types' }
  | { view: 'factories_states'; typeName: string }
  | { view: 'factories_list'; typeName: string; state: string }
  | { view: 'markets_states' }
  | { view: 'markets_in_state'; state: string }
  | { view: 'markets_sellers'; state: string; marketName: string }
  | { view: 'farms_types' }
  | { view: 'farms_states'; typeName: string }
  | { view: 'farms_list'; typeName: string; state: string };

interface MarketProductRow {
  id: string;
  shop_id: string;
  name: string;
  category?: string;
  price: number;
  stock?: number;
  image_url?: string;
}

export const ExploreNigeriaScreen: React.FC = () => {
  const { navigateTo } = useApp();

  const [step, setStep] = useState<ExploreStep>(() => consumeExploreSavedStep() || { view: 'home' });
  const [globalSearch, setGlobalSearch] = useState('');
  const [innerSearch, setInnerSearch] = useState('');
  const [companyStateFilter, setCompanyStateFilter] = useState<string>('All States');
  const [marketProductCategory, setMarketProductCategory] = useState<string>('All');
  const [stateSearch, setStateSearch] = useState('');

  // Debounce all search inputs by 500ms to prevent excessive API calls and filtering
  const debouncedGlobalSearch = useDebounce(globalSearch, 500);
  const debouncedInnerSearch = useDebounce(innerSearch, 500);
  const debouncedStateSearch = useDebounce(stateSearch, 500);

  const [businesses, setBusinesses] = useState<DirectoryBusiness[]>([]);
  const [stateMarkets, setStateMarkets] = useState<DirectoryMarket[]>([]);
  const [stateMarketsPage, setStateMarketsPage] = useState(1);
  const [stateMarketsTotalPages, setStateMarketsTotalPages] = useState(1);
  const [stateMarketsTotalItems, setStateMarketsTotalItems] = useState(0);
  const [isLoadingStateMarkets, setIsLoadingStateMarkets] = useState(false);
  const [searchedMarkets, setSearchedMarkets] = useState<DirectoryMarket[]>([]);
  const [marketProducts, setMarketProducts] = useState<MarketProductRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Instant market counts per state from built-in catalog (0 API calls)
  const marketCountByState = useMemo(() => {
    const map = new Map<string, number>();
    NIGERIA_MARKETS_CATALOG.forEach((m) => {
      map.set(m.state, (map.get(m.state) || 0) + 1);
    });
    return map;
  }, []);

  const loadDirectoryData = async (forceRefresh = false) => {
    setIsLoading(true);
    try {
      const cachedProducts = forceRefresh ? null : getCachedValue<MarketProductRow[]>('explore_market_products_v1');
      const [bizRes, prodRes] = await Promise.all([
        fetchDirectoryBusinessesFromSupabase({ includePending: false, forceRefresh }),
        cachedProducts
          ? Promise.resolve({ data: cachedProducts, error: null })
          : supabase
              .from('products')
              .select('id, shop_id, name, category, price, stock, image_url')
              .order('created_at', { ascending: false })
              .range(0, 19),
      ]);
      setBusinesses(bizRes.businesses);
      if (!prodRes.error && Array.isArray(prodRes.data)) {
        const rows = prodRes.data as MarketProductRow[];
        setMarketProducts(rows);
        if (!cachedProducts) {
          setCachedValue('explore_market_products_v1', rows, CACHE_TTL_5_MIN_MS);
        }
      }
    } catch (err) {
      console.warn('Explore Nigeria load note:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadDirectoryData(false);
  }, []);

  // Reset state markets page when state or 500ms-debounced inner search changes
  useEffect(() => {
    setStateMarketsPage(1);
  }, [step.view, step.view === 'markets_in_state' ? step.state : '', debouncedInnerSearch]);

  // Paginated fetch (20 items/page, 5-min cached) ONLY when viewing markets in a state
  useEffect(() => {
    if (step.view !== 'markets_in_state') return;
    let cancelled = false;
    setIsLoadingStateMarkets(true);
    fetchMarketsPageFromPocketBase({
      page: stateMarketsPage,
      perPage: 20,
      state: step.state,
      search: debouncedInnerSearch,
      includeInactive: false,
    })
      .then((res) => {
        if (cancelled) return;
        setStateMarkets(res.markets);
        setStateMarketsTotalPages(res.totalPages);
        setStateMarketsTotalItems(res.totalItems);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStateMarkets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [step, stateMarketsPage, debouncedInnerSearch]);

  // Debounced (500ms) server-paginated market search (max 20 items, 5-min cached) ONLY when user searches
  useEffect(() => {
    const q = debouncedGlobalSearch.trim();
    if (!q) {
      setSearchedMarkets([]);
      return;
    }
    let cancelled = false;
    fetchMarketsPageFromPocketBase({
      page: 1,
      perPage: 20,
      search: q,
      includeInactive: false,
    }).then((res) => {
      if (!cancelled) {
        setSearchedMarkets(res.markets);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedGlobalSearch]);

  const handleBack = () => {
    setInnerSearch('');
    setStateSearch('');
    switch (step.view) {
      case 'home':
        navigateTo('market');
        break;
      case 'companies_types':
      case 'factories_types':
      case 'markets_states':
      case 'farms_types':
        setStep({ view: 'home' });
        break;
      case 'companies_list':
        setCompanyStateFilter('All States');
        setStep({ view: 'companies_types' });
        break;
      case 'factories_states':
        setStep({ view: 'factories_types' });
        break;
      case 'factories_list':
        setStep({ view: 'factories_states', typeName: step.typeName });
        break;
      case 'markets_in_state':
        setStep({ view: 'markets_states' });
        break;
      case 'markets_sellers':
        setMarketProductCategory('All');
        setStep({ view: 'markets_in_state', state: step.state });
        break;
      case 'farms_states':
        setStep({ view: 'farms_types' });
        break;
      case 'farms_list':
        setStep({ view: 'farms_states', typeName: step.typeName });
        break;
    }
  };

  const openShopInMarket = (biz: DirectoryBusiness) => {
    setExploreSavedStep(step);
    const resolvedCategory = normalizeBusinessCategory(
      biz.business_category_label || biz.business_category
    );
    setSingleShopTarget({
      shopId: biz.shop_id || undefined,
      shopName: biz.name,
      ownerId: biz.owner_id,
      ownerName: biz.owner_name,
      ownerPhotoUrl: biz.owner_photo_url,
      logoUrl: biz.logo_url,
      cacCertificateUrl: biz.cac_certificate_url,
      cacVerified: biz.cac_verified,
      cacRcNumber: biz.cac_rc_number || null,
      businessCategory: resolvedCategory,
      stallNumber: biz.stall_number,
      marketName: biz.market_name,
      state: biz.state,
      city: biz.city,
      sellingLocation: biz.sellingLocation || biz.selling_location || null,
      phone: biz.phone,
      description: biz.description,
      businessType: biz.business_type,
      rating: biz.rating,
      isVerified: biz.is_verified,
      createdAt: biz.created_at,
      returnTo: 'explore_nigeria',
    });
    navigateTo(getProfileScreenForCategory(resolvedCategory));
  };

  const openRegistrationWithPrefill = (params: {
    businessCategory: DirectoryCategory;
    businessType?: string;
    state?: string;
    marketName?: string;
  }) => {
    setDirectoryRegistrationPrefill(params);
    navigateTo('merchant_register');
  };

  // Counts
  const countsByCategory = useMemo(() => {
    const counts = { company: 0, factory: 0, market: 0, farm: 0 };
    businesses.forEach((b) => {
      if (b.business_category in counts) {
        counts[b.business_category as DirectoryCategory] += 1;
      }
    });
    return counts;
  }, [businesses]);

  const headerTitle = useMemo(() => {
    switch (step.view) {
      case 'home':
        return 'Shop Anywhere in Nigeria';
      case 'companies_types':
        return 'Find Companies';
      case 'companies_list':
        return step.typeName;
      case 'factories_types':
        return 'Find Factories';
      case 'factories_states':
        return `${step.typeName} • Select State`;
      case 'factories_list':
        return `${step.typeName} in ${step.state}`;
      case 'markets_states':
        return 'Find Markets • Select State';
      case 'markets_in_state':
        return `Markets in ${step.state}`;
      case 'markets_sellers':
        return step.marketName;
      case 'farms_types':
        return 'Find Farms';
      case 'farms_states':
        return `${step.typeName} • Select State`;
      case 'farms_list':
        return `${step.typeName} in ${step.state}`;
    }
  }, [step]);

  // Global search results on Home (500ms debounced)
  const globalSearchResults = useMemo(() => {
    const q = debouncedGlobalSearch.trim().toLowerCase();
    if (!q) return null;

    const matchedBusinesses = businesses.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.business_type.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q) ||
        (b.city || '').toLowerCase().includes(q) ||
        (b.market_name || '').toLowerCase().includes(q)
    );

    const matchedCompanyTypes = COMPANY_TYPES.filter((t) => t.name.toLowerCase().includes(q));
    const matchedFactoryTypes = FACTORY_TYPES.filter((t) => t.name.toLowerCase().includes(q));
    const matchedFarmTypes = FARM_TYPES.filter((t) => t.name.toLowerCase().includes(q));
    const matchedStates = NIGERIA_STATES_ALL.filter((st) => st.toLowerCase().includes(q));

    return {
      matchedBusinesses,
      matchedMarkets: searchedMarkets.slice(0, 12),
      matchedCompanyTypes,
      matchedFactoryTypes,
      matchedFarmTypes,
      matchedStates,
    };
  }, [debouncedGlobalSearch, businesses, searchedMarkets]);

  const renderBusinessCard = (biz: DirectoryBusiness, ctaLabel: string) => {
    const resolvedCategory = normalizeBusinessCategory(
      biz.business_category_label || biz.business_category
    );
    const theme = getBusinessCategoryTheme(resolvedCategory);
    const rcDisplay = formatRcNumberDisplay(biz.cac_rc_number);
    const TypeIcon =
      resolvedCategory === 'Company'
        ? Building2
        : resolvedCategory === 'Factory'
        ? Factory
        : resolvedCategory === 'Farm'
        ? Sprout
        : Store;

    return (
      <div
        key={biz.id}
        onClick={() => openShopInMarket(biz)}
        className="p-[8px] rounded-[10px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 shadow-sm space-y-[6px] cursor-pointer transition"
      >
        <div className="flex items-start gap-[8px]">
          {/* Logo / Avatar */}
          <div className="w-10 h-10 rounded-[8px] bg-gradient-to-br from-purple-600 to-indigo-700 border border-purple-400/30 flex items-center justify-center text-white font-black text-xs shrink-0 overflow-hidden shadow-inner">
            {biz.logo_url ? (
              <img
                src={getThumbnailImageUrl(biz.logo_url, { width: 300, quality: 60 })}
                alt={biz.name}
                loading="lazy"
                decoding="async"
                onError={(e) => handleOptimizedImageError(e.currentTarget, biz.logo_url)}
                className="w-full h-full object-cover"
              />
            ) : (
              biz.name.slice(0, 2).toUpperCase()
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="text-[13px] font-bold leading-[1.1] text-white truncate">{biz.name}</h4>
              <span
                className={`inline-flex items-center gap-0.5 px-[6px] py-[2px] h-[16px] rounded-full text-[8.5px] font-black shrink-0 ${theme.badgePillClass}`}
              >
                <TypeIcon className="w-2.5 h-2.5" />
                <span>{theme.typeBadgeText}</span>
              </span>
              {biz.is_verified && (
                <span className="inline-flex items-center gap-0.5 px-[6px] py-[2px] h-[16px] rounded-full text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  <span>Verified</span>
                </span>
              )}
            </div>

            <p className="text-[11px] font-semibold leading-[1.1] text-amber-300 mt-0.5 truncate">
              {biz.owner_name ? `${theme.ownerLabel}: ${biz.owner_name} • ` : ''}
              {biz.business_type}
              {rcDisplay ? ` • ${rcDisplay}` : ''}
            </p>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[10px] leading-[1.1] text-purple-200">
              <span className="inline-flex items-center gap-1 min-w-0 truncate">
                <MapPin className="w-3 h-3 text-[#ff6b00] shrink-0" />
                <span className="truncate">
                  {[biz.market_name, biz.city, biz.state].filter(Boolean).join(', ')}
                </span>
              </span>
              <span className="inline-flex items-center gap-0.5 text-amber-300 font-bold shrink-0">
                <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                <span>{Number(biz.rating || 4.8).toFixed(1)}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold shrink-0">
                <Package className="w-2.5 h-2.5" />
                <span>{biz.product_count ?? 0} {(biz.product_count ?? 0) === 1 ? 'Product' : 'Products'}</span>
              </span>
            </div>

            {biz.price_range && (
              <p className="text-[10px] text-emerald-300 font-bold mt-0.5 leading-[1.1]">
                Price: {biz.price_range}
              </p>
            )}
          </div>
        </div>

        <div
          className="flex items-center gap-[6px] pt-[5px] border-t border-purple-800/40"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => openShopInMarket(biz)}
            className={`flex-1 h-[30px] min-h-[30px] px-2.5 rounded-[8px] ${theme.topContainerGradient} hover:brightness-110 text-white font-bold text-[11px] flex items-center justify-center gap-1 shadow-sm cursor-pointer active:scale-[0.98]`}
          >
            <TypeIcon className="w-3.5 h-3.5" />
            <span>
              {ctaLabel === 'View Shop' ? `View ${theme.shortNoun} >` : ctaLabel}
            </span>
          </button>

          {biz.phone && (
            <a
              href={`tel:${biz.phone}`}
              className="h-[30px] min-h-[30px] px-3 rounded-[8px] bg-purple-900/70 hover:bg-purple-800 border border-purple-600/50 text-purple-100 font-bold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Phone className="w-3 h-3 text-emerald-400" />
              <span>Call</span>
            </a>
          )}
        </div>
      </div>
    );
  };

  const renderStateSelector = (
    itemSubtitle: (stateName: string) => string,
    getStateCount: (stateName: string) => number,
    onSelectState: (stateName: string) => void
  ) => {
    const q = debouncedStateSearch.trim().toLowerCase();
    const filteredStates = NIGERIA_STATES_ALL.filter((st) => st.toLowerCase().includes(q));

    return (
      <div className="flex flex-col">
        {filteredStates.length === 0 ? (
          <div className="p-4 rounded-[10px] bg-[#23143f] border border-purple-800/60 text-center">
            <p className="text-xs font-bold text-purple-200">No state matches &ldquo;{stateSearch}&rdquo;</p>
          </div>
        ) : (
          filteredStates.map((st) => {
            const cnt = getStateCount(st);
            return (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setInnerSearch('');
                  setStateSearch('');
                  onSelectState(st);
                }}
                className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
              >
                <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#ff6b00]/25 to-purple-700/40 border border-[#ff6b00]/40 flex items-center justify-center text-[#ff6b00] shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>

                <div className="min-w-0 flex-1">
                  <h3 className="text-[13px] font-bold text-white leading-[1.1] truncate">{st}</h3>
                  <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                    {itemSubtitle(st)}
                  </p>
                </div>

                <div className="flex items-center gap-[5px] shrink-0">
                  <span
                    className={`h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center whitespace-nowrap ${
                      cnt > 0
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : 'bg-purple-950/80 text-purple-200 border border-purple-800/60'
                    }`}
                  >
                    {cnt} available
                  </span>
                  <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                </div>
              </button>
            );
          })
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#1a0f2e] text-white font-sans">
      <PhoneStatusBar dark={true} />

      {/* Top Header */}
      <header className="px-[8px] py-[6px] bg-[#130826] border-b border-purple-900/50 sticky top-0 z-30 shadow-md space-y-[6px]">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleBack}
            className="w-7 h-7 rounded-full bg-purple-900/50 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:bg-purple-800 transition cursor-pointer shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <Globe2 className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
              <h1 className="text-[15px] font-black leading-[1.1] text-white truncate">
                {headerTitle}
              </h1>
            </div>
            <p className="text-[10px] leading-[1.1] text-purple-300 truncate mt-[1px]">
              100% Escrow Protected • Verified Companies, Factories, Markets &amp; Farms
            </p>
          </div>

          <button
            type="button"
            onClick={() => loadDirectoryData(true)}
            className="w-7 h-7 rounded-[8px] bg-purple-900/40 border border-purple-700/50 flex items-center justify-center text-purple-200 hover:text-white cursor-pointer shrink-0"
            title="Refresh directory"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {step.view === 'home' && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search company, factory, market, farm, state..."
              className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-7 py-[8px] text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-purple-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {(step.view === 'companies_types' ||
          step.view === 'factories_types' ||
          step.view === 'farms_types' ||
          step.view === 'markets_in_state') && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={innerSearch}
              onChange={(e) => setInnerSearch(e.target.value)}
              placeholder={
                step.view === 'companies_types'
                  ? 'Search company type (e.g. Rice, Cement, Paint, Textile)...'
                  : step.view === 'factories_types'
                  ? 'Search factory type (e.g. Pure Water, Bakery, Block, Oil)...'
                  : step.view === 'farms_types'
                  ? 'Search farm type (e.g. Rice, Poultry, Catfish, Yam, Tomato)...'
                  : `Search market in ${step.state}...`
              }
              className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-7 py-[8px] text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
            />
            {innerSearch && (
              <button
                type="button"
                onClick={() => setInnerSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-purple-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {(step.view === 'markets_states' ||
          step.view === 'factories_states' ||
          step.view === 'farms_states') && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={stateSearch}
              onChange={(e) => setStateSearch(e.target.value)}
              placeholder="Search any state in Nigeria (e.g. Abia, Kano, Lagos, Abuja)..."
              className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-7 py-[8px] text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
            />
            {stateSearch && (
              <button
                type="button"
                onClick={() => setStateSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-purple-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </header>

      <main className="flex-1 overflow-y-auto px-[8px] pt-[6px] pb-[14px] space-y-[8px]">
        {/* ================= HOME VIEW: 4 MAIN CATEGORIES (2x2 GRID) ================= */}
        {step.view === 'home' && (
          <>
            {globalSearchResults ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs text-purple-300">
                  <span>Search results for &ldquo;{globalSearch}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => setGlobalSearch('')}
                    className="text-[#ff6b00] font-bold text-[11px]"
                  >
                    Clear
                  </button>
                </div>

                {globalSearchResults.matchedBusinesses.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-[10px] font-black uppercase text-emerald-300">
                      Registered Businesses ({globalSearchResults.matchedBusinesses.length})
                    </h3>
                    <div className="space-y-[5px]">
                      {globalSearchResults.matchedBusinesses.map((b) =>
                        renderBusinessCard(b, b.business_category === 'farm' ? 'Buy Direct from Farm' : 'View Shop')
                      )}
                    </div>
                  </div>
                )}

                {globalSearchResults.matchedCompanyTypes.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-[10px] font-black uppercase text-purple-300">Company Types</h3>
                    <div className="flex flex-col">
                      {globalSearchResults.matchedCompanyTypes.map((t) => (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => {
                            setGlobalSearch('');
                            setStep({ view: 'companies_list', typeName: t.name });
                          }}
                          className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left cursor-pointer overflow-hidden"
                        >
                          <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-purple-600/35 to-[#ff6b00]/25 border border-purple-500/40 flex items-center justify-center text-amber-300 shrink-0">
                            <Building2 className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-bold text-white leading-[1.1] truncate">{t.name}</p>
                            <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">{t.subtitle}</p>
                          </div>
                          <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {globalSearchResults.matchedFactoryTypes.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-[10px] font-black uppercase text-purple-300">Factory Types</h3>
                    <div className="flex flex-col">
                      {globalSearchResults.matchedFactoryTypes.map((t) => (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => {
                            setGlobalSearch('');
                            setStep({ view: 'factories_states', typeName: t.name });
                          }}
                          className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left cursor-pointer overflow-hidden"
                        >
                          <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#ff6b00]/30 to-purple-700/35 border border-[#ff6b00]/40 flex items-center justify-center text-orange-300 shrink-0">
                            <Factory className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-bold text-white leading-[1.1] truncate">{t.name}</p>
                            <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">{t.subtitle}</p>
                          </div>
                          <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {globalSearchResults.matchedFarmTypes.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-[10px] font-black uppercase text-purple-300">Farm Types</h3>
                    <div className="flex flex-col">
                      {globalSearchResults.matchedFarmTypes.map((t) => (
                        <button
                          key={t.name}
                          type="button"
                          onClick={() => {
                            setGlobalSearch('');
                            setStep({ view: 'farms_states', typeName: t.name });
                          }}
                          className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left cursor-pointer overflow-hidden"
                        >
                          <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-emerald-500/25 to-purple-700/35 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                            <Sprout className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-bold text-white leading-[1.1] truncate">{t.name}</p>
                            <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">{t.subtitle}</p>
                          </div>
                          <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {globalSearchResults.matchedMarkets.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-[10px] font-black uppercase text-purple-300">Markets</h3>
                    <div className="flex flex-col">
                      {globalSearchResults.matchedMarkets.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setGlobalSearch('');
                            setStep({ view: 'markets_sellers', state: m.state, marketName: m.name });
                          }}
                          className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left cursor-pointer overflow-hidden"
                        >
                          <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-purple-600/35 to-[#ff6b00]/25 border border-purple-400/40 text-amber-300 flex items-center justify-center shrink-0">
                            <Store className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-bold text-white leading-[1.1] truncate">{m.name}</p>
                            <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                              {m.city}, {m.state}
                            </p>
                          </div>
                          <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {globalSearchResults.matchedStates.length > 0 && (
                  <div className="space-y-1">
                    <h3 className="text-[10px] font-black uppercase text-purple-300">Browse Markets by State</h3>
                    <div className="flex flex-col">
                      {globalSearchResults.matchedStates.map((st) => {
                        const stateMarketCount = marketCountByState.get(st) || 0;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              setGlobalSearch('');
                              setStep({ view: 'markets_in_state', state: st });
                            }}
                            className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left cursor-pointer overflow-hidden"
                          >
                            <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#ff6b00]/25 to-purple-700/40 border border-[#ff6b00]/40 text-[#ff6b00] flex items-center justify-center shrink-0">
                              <MapPin className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13px] font-bold text-white leading-[1.1] truncate">{st}</p>
                              <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                                Browse major &amp; local markets in {st}
                              </p>
                            </div>
                            <div className="flex items-center gap-[5px] shrink-0">
                              <span className="h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                                {stateMarketCount} available
                              </span>
                              <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {globalSearchResults.matchedBusinesses.length === 0 &&
                  globalSearchResults.matchedMarkets.length === 0 &&
                  globalSearchResults.matchedCompanyTypes.length === 0 &&
                  globalSearchResults.matchedFactoryTypes.length === 0 &&
                  globalSearchResults.matchedFarmTypes.length === 0 &&
                  globalSearchResults.matchedStates.length === 0 && (
                    <div className="p-6 rounded-2xl bg-[#23143f] border border-purple-800/50 text-center space-y-2">
                      <p className="text-xs font-bold text-purple-200">No directory match found.</p>
                      <button
                        type="button"
                        onClick={() => openRegistrationWithPrefill({ businessCategory: 'market' })}
                        className="px-4 py-2 rounded-xl bg-[#ff6b00] text-white font-bold text-xs cursor-pointer"
                      >
                        Register Your Business
                      </button>
                    </div>
                  )}
              </div>
            ) : (
              <>
                {/* 4 Main Categories: Compact Full-Width 1-Column Vertical List */}
                <div className="flex flex-col">
                  {/* 1. Companies */}
                  <button
                    type="button"
                    onClick={() => {
                      setInnerSearch('');
                      setStep({ view: 'companies_types' });
                    }}
                    className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                  >
                    <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#6D28D9] to-[#ff6b00]/70 border border-purple-400/40 flex items-center justify-center text-[#FACC15] shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[13px] font-bold text-white leading-[1.1] truncate">Companies</h2>
                      <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                        Find Companies • {countsByCategory.company} registered
                      </p>
                    </div>
                    <div className="flex items-center gap-[5px] shrink-0">
                      <span className="h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center bg-purple-950/80 text-purple-100 border border-purple-700/50 whitespace-nowrap">
                        {COMPANY_TYPES.length} Types
                      </span>
                      <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                    </div>
                  </button>

                  {/* 2. Factories */}
                  <button
                    type="button"
                    onClick={() => {
                      setInnerSearch('');
                      setStep({ view: 'factories_types' });
                    }}
                    className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                  >
                    <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#EA580C] to-purple-800 border border-orange-400/40 flex items-center justify-center text-white shrink-0">
                      <Factory className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[13px] font-bold text-white leading-[1.1] truncate">Factories</h2>
                      <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                        Find Factories • {countsByCategory.factory} registered
                      </p>
                    </div>
                    <div className="flex items-center gap-[5px] shrink-0">
                      <span className="h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center bg-purple-950/80 text-purple-100 border border-purple-700/50 whitespace-nowrap">
                        {FACTORY_TYPES.length} Types
                      </span>
                      <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                    </div>
                  </button>

                  {/* 3. Markets */}
                  <button
                    type="button"
                    onClick={() => {
                      setStateSearch('');
                      setStep({ view: 'markets_states' });
                    }}
                    className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                  >
                    <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#7C3AED] to-[#EA580C] border border-purple-400/40 flex items-center justify-center text-[#FACC15] shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[13px] font-bold text-white leading-[1.1] truncate">Markets</h2>
                      <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                        Find Markets • 36 States + FCT
                      </p>
                    </div>
                    <div className="flex items-center gap-[5px] shrink-0">
                      <span className="h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 whitespace-nowrap">
                        {countsByCategory.market} {countsByCategory.market === 1 ? 'shop' : 'shops'}
                      </span>
                      <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                    </div>
                  </button>

                  {/* 4. Farms */}
                  <button
                    type="button"
                    onClick={() => {
                      setInnerSearch('');
                      setStep({ view: 'farms_types' });
                    }}
                    className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                  >
                    <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#059669] to-purple-800 border border-emerald-400/40 flex items-center justify-center text-emerald-100 shrink-0">
                      <Sprout className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[13px] font-bold text-white leading-[1.1] truncate">Farms</h2>
                      <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                        Find Farms • {countsByCategory.farm} registered
                      </p>
                    </div>
                    <div className="flex items-center gap-[5px] shrink-0">
                      <span className="h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center bg-purple-950/80 text-purple-100 border border-purple-700/50 whitespace-nowrap">
                        {FARM_TYPES.length} Types
                      </span>
                      <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                    </div>
                  </button>
                </div>

                {/* Escrow & Register Strip */}
                <div className="px-[8px] py-[6px] rounded-[10px] bg-[#23143f] border border-purple-700/50 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <p className="text-[10px] text-purple-200 leading-[1.15] truncate">
                      Every order is protected by Naznet Escrow.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openRegistrationWithPrefill({ businessCategory: 'company' })}
                    className="px-2 py-1 rounded-[8px] bg-[#ff6b00] text-white text-[10px] font-black shrink-0 cursor-pointer"
                  >
                    + Register
                  </button>
                </div>

                {/* Featured Verified Sellers from Supabase */}
                {businesses.length > 0 && (
                  <div className="space-y-[5px]">
                    <div className="flex items-center justify-between px-0.5">
                      <h3 className="text-[11px] font-black text-white uppercase tracking-wider">
                        Verified Sellers Across Nigeria ({businesses.length})
                      </h3>
                    </div>
                    <div className="space-y-[5px]">
                      {businesses.slice(0, 6).map((b) =>
                        renderBusinessCard(
                          b,
                          b.business_category === 'farm'
                            ? 'Buy Direct from Farm'
                            : b.business_category === 'factory'
                            ? 'Shop Now'
                            : 'View Shop'
                        )
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ================= FLOW 1: COMPANIES - STEP 1 (ALL TYPES - VERTICAL LIST) ================= */}
        {step.view === 'companies_types' && (
          <div className="flex flex-col">
            {COMPANY_TYPES.filter((t) =>
              t.name.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase()) ||
              t.subtitle.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase())
            ).map((t) => {
              const count = businesses.filter(
                (b) => b.business_category === 'company' && b.business_type === t.name
              ).length;
              return (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => {
                    setInnerSearch('');
                    setCompanyStateFilter('All States');
                    setStep({ view: 'companies_list', typeName: t.name });
                  }}
                  className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                >
                  <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-purple-600/35 to-[#ff6b00]/25 border border-purple-500/40 flex items-center justify-center text-amber-300 shrink-0">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[13px] font-bold text-white leading-[1.1] truncate">{t.name}</h3>
                    <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">{t.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-[5px] shrink-0">
                    <span
                      className={`h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center whitespace-nowrap ${
                        count > 0
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-purple-950/80 text-purple-200 border border-purple-800/60'
                      }`}
                    >
                      {count} registered
                    </span>
                    <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* ================= FLOW 1: COMPANIES - STEP 2 & 3 (LIST + STATE FILTER) ================= */}
        {step.view === 'companies_list' && (() => {
          const matching = businesses
            .filter((b) => b.business_category === 'company' && b.business_type === step.typeName)
            .filter((b) => companyStateFilter === 'All States' || b.state === companyStateFilter)
            .filter(
              (b) =>
                !debouncedInnerSearch.trim() ||
                b.name.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase()) ||
                (b.city || '').toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase())
            );

          return (
            <div className="space-y-2">
              {/* Filter by State + Search by Company Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={innerSearch}
                    onChange={(e) => setInnerSearch(e.target.value)}
                    placeholder={`Search ${step.typeName}...`}
                    className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-3 py-[8px] text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
                  />
                </div>
                <select
                  value={companyStateFilter}
                  onChange={(e) => setCompanyStateFilter(e.target.value)}
                  className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] px-2.5 text-[12px] font-bold text-white focus:outline-none focus:border-[#ff6b00]"
                >
                  <option value="All States">All States (36 + FCT)</option>
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {matching.length > 0 ? (
                <div className="space-y-[5px]">
                  {matching.map((biz) => renderBusinessCard(biz, 'View Shop'))}
                </div>
              ) : (
                <div className="p-7 rounded-3xl bg-[#23143f] border border-purple-800/60 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-purple-900/60 border border-purple-700/50 text-amber-300 flex items-center justify-center mx-auto">
                    <Building2 className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-black text-white">
                    No {step.typeName} yet in Naznet Market
                  </h3>
                  <p className="text-xs text-purple-300 max-w-xs mx-auto">
                    Be the first verified {step.typeName} to register and reach buyers nationwide with 100% Escrow.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openRegistrationWithPrefill({
                        businessCategory: 'company',
                        businessType: step.typeName,
                        state: companyStateFilter !== 'All States' ? companyStateFilter : undefined,
                      })
                    }
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs inline-flex items-center gap-1.5 shadow-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Register Your Company</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= FLOW 2: FACTORIES - STEP 1 (ALL TYPES - VERTICAL LIST) ================= */}
        {step.view === 'factories_types' && (
          <div className="flex flex-col">
            {FACTORY_TYPES.filter((t) =>
              t.name.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase()) ||
              t.subtitle.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase())
            ).map((t) => {
              const count = businesses.filter(
                (b) => b.business_category === 'factory' && b.business_type === t.name
              ).length;
              return (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => {
                    setInnerSearch('');
                    setStateSearch('');
                    setStep({ view: 'factories_states', typeName: t.name });
                  }}
                  className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                >
                  <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-[#ff6b00]/30 to-purple-700/35 border border-[#ff6b00]/40 flex items-center justify-center text-orange-300 shrink-0">
                    <Factory className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[13px] font-bold text-white leading-[1.1] truncate">{t.name}</h3>
                    <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">{t.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-[5px] shrink-0">
                    <span
                      className={`h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center whitespace-nowrap ${
                        count > 0
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-purple-950/80 text-purple-200 border border-purple-800/60'
                      }`}
                    >
                      {count} registered
                    </span>
                    <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* ================= FLOW 2: FACTORIES - STEP 2 (STATE SELECTOR - VERTICAL LIST) ================= */}
        {step.view === 'factories_states' &&
          renderStateSelector(
            (st) => `${step.typeName} in ${st}`,
            (st) =>
              businesses.filter(
                (b) =>
                  b.business_category === 'factory' &&
                  b.business_type === step.typeName &&
                  b.state === st
              ).length,
            (st) => setStep({ view: 'factories_list', typeName: step.typeName, state: st })
          )}

        {/* ================= FLOW 2: FACTORIES - STEP 3 (LIST IN STATE) ================= */}
        {step.view === 'factories_list' && (() => {
          const matching = businesses
            .filter(
              (b) =>
                b.business_category === 'factory' &&
                b.business_type === step.typeName &&
                b.state === step.state
            )
            .filter(
              (b) =>
                !debouncedInnerSearch.trim() ||
                b.name.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase()) ||
                (b.city || '').toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase())
            );

          return (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={innerSearch}
                  onChange={(e) => setInnerSearch(e.target.value)}
                  placeholder={`Search factory in ${step.state}...`}
                  className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-3 py-[8px] text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
                />
              </div>

              {matching.length > 0 ? (
                <div className="space-y-[5px]">
                  {matching.map((biz) => renderBusinessCard(biz, 'Shop Now'))}
                </div>
              ) : (
                <div className="p-7 rounded-3xl bg-[#23143f] border border-purple-800/60 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-orange-500/20 border border-orange-500/30 text-orange-300 flex items-center justify-center mx-auto">
                    <Factory className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-black text-white">
                    No {step.typeName} in {step.state} yet
                  </h3>
                  <p className="text-xs text-purple-300 max-w-xs mx-auto">
                    Own or manage a {step.typeName} in {step.state}? List your factory and sell wholesale across Nigeria.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openRegistrationWithPrefill({
                        businessCategory: 'factory',
                        businessType: step.typeName,
                        state: step.state,
                      })
                    }
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs inline-flex items-center gap-1.5 shadow-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Register Your Factory in {step.state}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= FLOW 3: MARKETS - STEP 1 (STATE SELECTOR - VERTICAL LIST) ================= */}
        {step.view === 'markets_states' &&
          renderStateSelector(
            (st) => `Browse major & local markets in ${st}`,
            (st) => marketCountByState.get(st) || 0,
            (st) => setStep({ view: 'markets_in_state', state: st })
          )}

        {/* ================= FLOW 3: MARKETS - STEP 2 (MARKETS IN STATE — 20/PAGE PAGINATED) ================= */}
        {step.view === 'markets_in_state' && (() => {
          return (
            <div className="flex flex-col space-y-2">
              {isLoadingStateMarkets ? (
                <div className="p-6 rounded-[10px] bg-[#23143f] border border-purple-800/60 text-center text-xs text-purple-200">
                  Loading markets in {step.state}...
                </div>
              ) : stateMarkets.length === 0 ? (
                <div className="p-5 rounded-[10px] bg-[#23143f] border border-purple-800/60 text-center text-xs text-purple-200">
                  No markets found in {step.state}.
                </div>
              ) : (
                <div className="flex flex-col">
                  {stateMarkets.map((mkt) => {
                    const sellerCount = businesses.filter(
                      (b) =>
                        b.business_category === 'market' &&
                        (b.state === step.state ||
                          (b.market_name || '').toLowerCase().includes(mkt.name.toLowerCase().split(' ')[0])) &&
                        ((b.market_name || '').toLowerCase() === mkt.name.toLowerCase() ||
                          (b.market_name || '').toLowerCase().includes(mkt.name.toLowerCase()) ||
                          mkt.name.toLowerCase().includes((b.market_name || '___').toLowerCase()))
                    ).length;

                    return (
                      <button
                        key={mkt.id}
                        type="button"
                        onClick={() => {
                          setMarketProductCategory('All');
                          setStep({ view: 'markets_sellers', state: step.state, marketName: mkt.name });
                        }}
                        className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                      >
                        <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-purple-600/35 to-[#ff6b00]/25 border border-purple-400/40 text-amber-300 flex items-center justify-center shrink-0">
                          <Store className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="text-[13px] font-bold text-white leading-[1.1] truncate">{mkt.name}</h4>
                          <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">
                            {mkt.city}, {mkt.state} • {mkt.type}
                          </p>
                        </div>
                        <div className="flex items-center gap-[5px] shrink-0">
                          <span
                            className={`h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center whitespace-nowrap ${
                              sellerCount > 0
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-purple-950/80 text-purple-200 border border-purple-800/60'
                            }`}
                          >
                            {sellerCount} {sellerCount === 1 ? 'Seller' : 'Sellers'}
                          </span>
                          <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {stateMarketsTotalPages > 1 && (
                <div className="flex items-center justify-between pt-2 border-t border-purple-800/50 text-[11px] text-purple-200">
                  <span>
                    Page {stateMarketsPage} of {stateMarketsTotalPages} ({stateMarketsTotalItems} markets)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={stateMarketsPage <= 1 || isLoadingStateMarkets}
                      onClick={() => setStateMarketsPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-lg bg-[#23143f] hover:bg-[#2c194f] border border-purple-700/60 font-bold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3 h-3" />
                      <span>Prev</span>
                    </button>
                    <button
                      type="button"
                      disabled={stateMarketsPage >= stateMarketsTotalPages || isLoadingStateMarkets}
                      onClick={() => setStateMarketsPage((p) => Math.min(stateMarketsTotalPages, p + 1))}
                      className="px-2.5 py-1 rounded-lg bg-[#23143f] hover:bg-[#2c194f] border border-purple-700/60 font-bold inline-flex items-center gap-0.5 cursor-pointer disabled:opacity-40"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= FLOW 3: MARKETS - STEP 3 (SHOP LIST IN MARKET -> OPEN SINGLE SHOP) ================= */}
        {step.view === 'markets_sellers' && (() => {
          const marketLower = step.marketName.toLowerCase();
          const stateLower = step.state.toLowerCase();
          const sellersInMarket = businesses.filter((b) => {
            if (b.business_category !== 'market') return false;
            const bState = (b.state || '').toLowerCase();
            if (bState && stateLower && bState !== stateLower) return false;
            const bm = (b.market_name || '').toLowerCase();
            return bm === marketLower || bm.includes(marketLower) || (bm && marketLower.includes(bm));
          });

          const shopIds = new Set(sellersInMarket.map((s) => s.shop_id).filter(Boolean) as string[]);
          const productsInMarket = marketProducts
            .filter((p) => shopIds.has(String(p.shop_id)))
            .filter((p) => {
              const raw = p as any;
              if (raw?.is_out_of_stock === true || raw?.out_of_stock === true) return false;
              const stockVal = Number(p.stock ?? 0);
              const reservedVal = Number(raw?.reserved_stock ?? 0);
              return Math.max(0, stockVal - reservedVal) > 0;
            })
            .filter((p) => {
              if (marketProductCategory === 'All') return true;
              const cat = (p.category || '').trim().toLowerCase();
              const target = marketProductCategory.trim().toLowerCase();
              return cat === target || cat.includes(target.split('/')[0].split(' ')[0]);
            });

          return (
            <div className="space-y-3">
              {/* Category Filter Chips (Horizontally Scrollable — Full 8 Names) */}
              <div className="flex items-center flex-nowrap gap-1.5 overflow-x-auto scrollbar-none pb-1">
                {['All', ...MARKET_SHOP_CATEGORIES].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setMarketProductCategory(cat)}
                    className={`px-3 py-1 rounded-xl text-[10px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                      marketProductCategory === cat
                        ? 'bg-[#ff6b00] text-white'
                        : 'bg-[#23143f] text-purple-300 border border-purple-800/50'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {sellersInMarket.length > 0 ? (
                <>
                  <div className="space-y-[5px]">
                    <h3 className="text-[11px] font-black uppercase tracking-wider text-purple-300">
                      Registered Shops in {step.marketName} ({sellersInMarket.length})
                    </h3>
                    {sellersInMarket.map((biz) => renderBusinessCard(biz, 'View Shop >'))}
                  </div>

                  {productsInMarket.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[11px] font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5" />
                        <span>Products in {step.marketName} ({productsInMarket.length})</span>
                      </h3>
                      <div className="grid grid-cols-2 gap-2.5">
                        {productsInMarket.map((prod) => {
                          const seller = sellersInMarket.find(
                            (s) => String(s.shop_id) === String(prod.shop_id)
                          );
                          return (
                            <div
                              key={prod.id}
                              onClick={() => seller && openShopInMarket(seller)}
                              className="bg-[#23143f] rounded-2xl border border-purple-800/50 overflow-hidden cursor-pointer hover:border-[#ff6b00]"
                            >
                              <div className="h-28 bg-purple-950/70">
                                <img
                                  src={
                                    prod.image_url
                                      ? getThumbnailImageUrl(prod.image_url, {
                                          width: 300,
                                          quality: 60,
                                        })
                                      : 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=300&auto=format&fit=crop&q=60'
                                  }
                                  alt={prod.name}
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) =>
                                    handleOptimizedImageError(
                                      e.currentTarget,
                                      prod.image_url,
                                      'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=400&auto=format&fit=crop&q=60'
                                    )
                                  }
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="p-2.5 space-y-1">
                                <p className="text-[11px] font-bold text-white truncate">{prod.name}</p>
                                <p className="text-[11px] font-black text-amber-400">
                                  ₦{Number(prod.price || 0).toLocaleString()}
                                </p>
                                <p className="text-[9px] text-purple-300 truncate">
                                  {seller?.name || 'Verified Seller'}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-7 rounded-3xl bg-[#23143f] border border-purple-800/60 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-blue-500/20 border border-blue-400/30 text-blue-300 flex items-center justify-center mx-auto">
                    <Store className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-black text-white">
                    No seller registered in {step.marketName} yet
                  </h3>
                  <p className="text-xs text-purple-300 max-w-xs mx-auto">
                    Do you have a shop or stall in {step.marketName}, {step.state}? Register now and start receiving Escrow orders!
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openRegistrationWithPrefill({
                        businessCategory: 'market',
                        state: step.state,
                        marketName: step.marketName,
                      })
                    }
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs inline-flex items-center gap-1.5 shadow-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Be first Seller in {step.marketName}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* ================= FLOW 4: FARMS - STEP 1 (ALL FARM TYPES - VERTICAL LIST) ================= */}
        {step.view === 'farms_types' && (
          <div className="flex flex-col">
            {FARM_TYPES.filter((t) =>
              t.name.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase()) ||
              t.subtitle.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase())
            ).map((t) => {
              const count = businesses.filter(
                (b) => b.business_category === 'farm' && b.business_type === t.name
              ).length;
              return (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => {
                    setInnerSearch('');
                    setStateSearch('');
                    setStep({ view: 'farms_states', typeName: t.name });
                  }}
                  className="w-full h-[50px] min-h-[50px] max-h-[50px] bg-[#23143f] hover:bg-[#2c194f] border border-purple-800/60 hover:border-[#ff6b00]/70 rounded-[10px] px-[8px] py-[6px] mb-[5px] last:mb-0 flex items-center gap-[8px] text-left transition cursor-pointer active:scale-[0.99] overflow-hidden"
                >
                  <div className="w-[30px] h-[30px] rounded-[8px] bg-gradient-to-br from-emerald-500/25 to-purple-700/35 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                    <Sprout className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[13px] font-bold text-white leading-[1.1] truncate">{t.name}</h3>
                    <p className="text-[11px] text-slate-300 leading-[1.1] truncate mt-[2px]">{t.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-[5px] shrink-0">
                    <span
                      className={`h-[18px] px-[6px] py-[3px] rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center whitespace-nowrap ${
                        count > 0
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-purple-950/80 text-purple-200 border border-purple-800/60'
                      }`}
                    >
                      {count} registered
                    </span>
                    <ChevronRight className="w-3 h-3 text-[#ff6b00] shrink-0" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* ================= FLOW 4: FARMS - STEP 2 (STATE SELECTOR - VERTICAL LIST) ================= */}
        {step.view === 'farms_states' &&
          renderStateSelector(
            (st) => `${step.typeName} in ${st}`,
            (st) =>
              businesses.filter(
                (b) =>
                  b.business_category === 'farm' &&
                  b.business_type === step.typeName &&
                  b.state === st
              ).length,
            (st) => setStep({ view: 'farms_list', typeName: step.typeName, state: st })
          )}

        {/* ================= FLOW 4: FARMS - STEP 3 (LIST IN STATE) ================= */}
        {step.view === 'farms_list' && (() => {
          const matching = businesses
            .filter(
              (b) =>
                b.business_category === 'farm' &&
                b.business_type === step.typeName &&
                b.state === step.state
            )
            .filter(
              (b) =>
                !debouncedInnerSearch.trim() ||
                b.name.toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase()) ||
                (b.city || '').toLowerCase().includes(debouncedInnerSearch.trim().toLowerCase())
            );

          return (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-purple-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={innerSearch}
                  onChange={(e) => setInnerSearch(e.target.value)}
                  placeholder={`Search farm in ${step.state}...`}
                  className="w-full h-[38px] bg-[#1e0e38] border border-purple-800/70 rounded-[10px] pl-8 pr-3 py-[8px] text-[12px] text-white placeholder-purple-400/60 focus:outline-none focus:border-[#ff6b00]"
                />
              </div>

              {matching.length > 0 ? (
                <div className="space-y-[5px]">
                  {matching.map((biz) => renderBusinessCard(biz, 'Buy Direct from Farm'))}
                </div>
              ) : (
                <div className="p-7 rounded-3xl bg-[#23143f] border border-purple-800/60 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 flex items-center justify-center mx-auto">
                    <Sprout className="w-7 h-7" />
                  </div>
                  <h3 className="text-sm font-black text-white">
                    No {step.typeName} in {step.state} yet
                  </h3>
                  <p className="text-xs text-purple-300 max-w-xs mx-auto">
                    Are you a farmer or agro-dealer in {step.state}? Register your farm to sell directly to buyers nationwide.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      openRegistrationWithPrefill({
                        businessCategory: 'farm',
                        businessType: step.typeName,
                        state: step.state,
                      })
                    }
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#ff6b00] to-amber-500 text-white font-black text-xs inline-flex items-center gap-1.5 shadow-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Register Your Farm in {step.state}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })()}
      </main>
    </div>
  );
};
