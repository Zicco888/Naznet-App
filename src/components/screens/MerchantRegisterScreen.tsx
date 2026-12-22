import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { getAppUrl } from '../../config/appUrl';
import {
  ArrowLeft,
  Store,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
  Building2,
  Factory,
  Sprout,
  MapPin,
  Upload,
  AlertCircle,
  Sparkles,
  Phone,
  FileText,
  User,
  Image as ImageIcon,
  Clock,
  Loader2,
} from 'lucide-react';
import { submitMerchantRequest } from '../../utils/marketStorage';
import { getCurrentNaznetUser, setCurrentUserV3 } from '../../utils/userStorage';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import { fetchUserFreezeStatusFromSupabase } from '../../lib/accountFreeze';
import {
  DirectoryCategory,
  NIGERIA_STATES_ALL,
  getBusinessTypesForCategory,
  getMarketsForStateCatalog,
} from '../../data/nigeriaDirectoryCatalog';
import {
  consumeDirectoryRegistrationPrefill,
  createDirectoryBusinessInSupabase,
  fetchMarketsPageFromPocketBase,
  uploadShopDocumentToSupabase,
  setSingleShopTarget,
  DirectoryMarket,
} from '../../lib/nigeriaDirectory';
import { getThumbnailUrl } from '../../lib/imageOptimization';
import {
  normalizeBusinessCategory,
  isCacRcRequiredForCategory,
  getBusinessCategoryTheme,
  getProfileScreenForCategory,
  saveShopCategoryMetaSupplement,
} from '../../lib/businessCategories';
import {
  SELLING_LOCATION_OPTIONS,
  saveSellingLocationSupplement,
} from '../../lib/sellingLocation';
import {
  lookupStaffByReferralCode,
  saveVendorStaffReferralSupplement,
} from '../../lib/staffManagement';
import {
  PublicBranchSummary,
  fetchPublicActiveBranches,
  findNearestBranchForState,
  saveVendorBranchSupplement,
} from '../../lib/branchManagement';
import confetti from 'canvas-confetti';

export const MerchantRegisterScreen: React.FC = () => {
  const { navigateTo } = useApp();
  const currentUser = getCurrentNaznetUser();
  const [initialPrefill] = useState(() => consumeDirectoryRegistrationPrefill());

  const initialCat: DirectoryCategory = initialPrefill?.businessCategory || 'market';
  const initialTypes = getBusinessTypesForCategory(initialCat);

  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState(currentUser.name || '');
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [businessCategory, setBusinessCategory] = useState<DirectoryCategory>(initialCat);
  const [businessType, setBusinessType] = useState(
    initialPrefill?.businessType && initialTypes.includes(initialPrefill.businessType)
      ? initialPrefill.businessType
      : initialTypes[0]
  );
  const [selectedState, setSelectedState] = useState(initialPrefill?.state || 'FCT Abuja');
  const [cityName, setCityName] = useState('');
  const [marketName, setMarketName] = useState(initialPrefill?.marketName || '');
  const [customMarketName, setCustomMarketName] = useState('');
  const [sellingLocation, setSellingLocation] = useState<string>('');
  const [priceRange, setPriceRange] = useState('');
  const [allMarkets, setAllMarkets] = useState<DirectoryMarket[]>([]);
  const [location, setLocation] = useState(initialPrefill?.marketName ? `${initialPrefill.marketName}, ${initialPrefill.state || ''}` : '');
  const [stallNumber, setStallNumber] = useState('');
  const [farmSize, setFarmSize] = useState('');
  const [cac, setCac] = useState('');
  const [kycNumber, setKycNumber] = useState('');
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [ownerPhotoUrl, setOwnerPhotoUrl] = useState<string>('');
  const [cacCertificateUrl, setCacCertificateUrl] = useState<string>('');
  const [uploadingDoc, setUploadingDoc] = useState<'logo' | 'owner' | 'cac' | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [registeredShopId, setRegisteredShopId] = useState<string | null>(null);

  const canonicalCategory = normalizeBusinessCategory(businessCategory);
  const categoryTheme = getBusinessCategoryTheme(canonicalCategory);
  const isRcRequired = isCacRcRequiredForCategory(canonicalCategory);

  React.useEffect(() => {
    if (!selectedState) return;
    let cancelled = false;
    fetchMarketsPageFromPocketBase({
      page: 1,
      perPage: 20,
      state: selectedState,
      includeInactive: false,
    }).then((res) => {
      if (!cancelled) setAllMarkets(res.markets);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedState]);

  const stateMarketsList = React.useMemo(() => {
    const fromDb = allMarkets.filter((m) => m.state === selectedState);
    return fromDb.length > 0 ? fromDb : getMarketsForStateCatalog(selectedState);
  }, [allMarkets, selectedState]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [publicBranches, setPublicBranches] = useState<PublicBranchSummary[]>([]);

  React.useEffect(() => {
    let active = true;
    fetchPublicActiveBranches().then((list) => {
      if (active) setPublicBranches(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const matchedVendorBranch = React.useMemo(
    () => findNearestBranchForState(selectedState, publicBranches),
    [selectedState, publicBranches]
  );

  // Read ?ref= param if present
  const refParam = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('ref') || 'Admin'
    : 'Admin';

  const [staffReferralCode, setStaffReferralCode] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const r = (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase();
      if (/^NZN-(?:[A-Z]{2,5}-){1,3}\d{4}$/.test(r)) return r;
    }
    return '';
  });
  const [verifiedReferrerStaff, setVerifiedReferrerStaff] = useState<{
    id: string;
    name: string;
    staffCode: string;
    role: string;
    roleLabel?: string;
  } | null>(null);
  const [staffCodeCheckMsg, setStaffCodeCheckMsg] = useState<string | null>(null);
  const [staffCodeInvalid, setStaffCodeInvalid] = useState<boolean>(false);

  React.useEffect(() => {
    const clean = staffReferralCode.trim().toUpperCase();
    if (!clean) {
      setVerifiedReferrerStaff(null);
      setStaffCodeCheckMsg(null);
      setStaffCodeInvalid(false);
      return;
    }
    if (!/^NZN-(?:[A-Z]{2,5}-){1,3}\d{4}$/.test(clean)) {
      setVerifiedReferrerStaff(null);
      setStaffCodeInvalid(true);
      setStaffCodeCheckMsg('Invalid Staff Code, please check or leave empty');
      return;
    }
    let active = true;
    setStaffCodeInvalid(false);
    lookupStaffByReferralCode(clean).then((res) => {
      if (!active) return;
      if (res.found && res.staff) {
        setVerifiedReferrerStaff(res.staff);
        setStaffCodeInvalid(false);
        const roleDisp = res.staff.roleLabel || res.staff.role;
        setStaffCodeCheckMsg(`Invited by: ${res.staff.name} (${roleDisp})`);
      } else {
        setVerifiedReferrerStaff(null);
        setStaffCodeInvalid(true);
        setStaffCodeCheckMsg('Invalid Staff Code, please check or leave empty');
      }
    });
    return () => {
      active = false;
    };
  }, [staffReferralCode]);

  const shareableLink = `${getAppUrl()}/merchant-register?ref=${encodeURIComponent(refParam)}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      setError(`Please enter your ${categoryTheme.shortNoun} Name.`);
      return;
    }
    if (!ownerName.trim()) {
      setError(`Please enter the ${categoryTheme.ownerLabel} Name.`);
      return;
    }
    if (!phone.trim() || phone.trim().length < 10) {
      setError('Please enter a valid Naznet phone number.');
      return;
    }
    if (isRcRequired && !cac.trim()) {
      setError('CAC RC Number is required for Company / Factory / Farm');
      return;
    }
    if (!sellingLocation.trim()) {
      setError('Please select where you want to sell.');
      return;
    }
    if (!location.trim()) {
      setError(
        businessCategory === 'farm'
          ? 'Please specify your Farm Location / LGA.'
          : businessCategory === 'company'
          ? 'Please enter your Company Address.'
          : businessCategory === 'factory'
          ? 'Please enter your Factory Address.'
          : 'Please specify your physical shop market location (e.g. Wuse Market Abuja, Shop No 12).'
      );
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      // Resolve UUID for owner_id
      let targetOwnerId: string = String(currentUser.id || (typeof window !== 'undefined' && (window as any).appState?.currentUserId) || '');
      if (!targetOwnerId || !/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{15})$/i.test(targetOwnerId)) {
        try {
          const { data: dbUser } = await supabase
            .from('users')
            .select('id')
            .or(`phone.eq.${phone.trim()},email.eq.${(currentUser.email || '').toLowerCase()}`)
            .maybeSingle();
          if (dbUser?.id) {
            targetOwnerId = dbUser.id;
          }
        } catch (err) {
          console.log('UUID lookup caught:', err);
        }
      }

      if (!targetOwnerId) {
        setError('Please log in to your Naznet account first to register as a merchant.');
        setIsSubmitting(false);
        return;
      }

      const freezeCheck = await fetchUserFreezeStatusFromSupabase(targetOwnerId);
      if (freezeCheck.isFrozen) {
        setError(`Account Frozen: ${freezeCheck.frozenReason || 'Cannot create a shop while your account is frozen.'}`);
        setIsSubmitting(false);
        navigateTo('frozen');
        return;
      }

      const effectiveMarket =
        businessCategory === 'market'
          ? (marketName === '__other__' ? customMarketName.trim() : marketName.trim())
          : undefined;

      const farmSizeClean = businessCategory === 'farm' ? farmSize.trim() : '';
      const stallOrSizeValue =
        businessCategory === 'farm'
          ? [location.trim(), farmSizeClean ? `Size: ${farmSizeClean}` : ''].filter(Boolean).join(' • ')
          : stallNumber.trim() || location.trim();

      const fullMarketString = effectiveMarket
        ? `${effectiveMarket}, ${cityName.trim() || selectedState}`
        : `${location.trim()} (${cityName.trim() ? `${cityName.trim()}, ` : ''}${selectedState})`;

      const resolvedLogo = logoUrl || null;
      const cleanRcNumber = cac.trim() || null;
      const cleanSellingLocation = sellingLocation.trim();

      // Resolve optional Staff Referral Code before inserting shop (BLOCK submit if non-empty & invalid)
      let resolvedReferredById: string | null = verifiedReferrerStaff?.id || null;
      let resolvedReferredByCode: string | null = verifiedReferrerStaff?.staffCode || null;
      const cleanRefCode = staffReferralCode.trim().toUpperCase();
      if (cleanRefCode) {
        if (!/^NZN-(?:[A-Z]{2,5}-){1,3}\d{4}$/.test(cleanRefCode)) {
          setStaffCodeInvalid(true);
          setStaffCodeCheckMsg('Invalid Staff Code, please check or leave empty');
          setError('Invalid Staff Code, please check or leave empty.');
          setIsSubmitting(false);
          return;
        }
        if (!resolvedReferredById) {
          const lookup = await lookupStaffByReferralCode(cleanRefCode);
          if (lookup.found && lookup.staff) {
            resolvedReferredById = lookup.staff.id;
            resolvedReferredByCode = lookup.staff.staffCode;
            setVerifiedReferrerStaff(lookup.staff);
            setStaffCodeInvalid(false);
            setStaffCodeCheckMsg(
              `Invited by: ${lookup.staff.name} (${lookup.staff.roleLabel || lookup.staff.role})`
            );
          } else {
            setStaffCodeInvalid(true);
            setStaffCodeCheckMsg('Invalid Staff Code, please check or leave empty');
            setError('Invalid Staff Code, please check or leave empty.');
            setIsSubmitting(false);
            return;
          }
        }
      }

      const fullShopPayload: any = {
        owner_id: targetOwnerId,
        name: shopName.trim(),
        owner_name: ownerName.trim(),
        category: businessType,
        business_type: businessType,
        business_category: canonicalCategory,
        cac_rc_number: cleanRcNumber,
        market: fullMarketString,
        market_name: effectiveMarket || null,
        state: selectedState,
        sellingLocation: cleanSellingLocation,
        selling_location: cleanSellingLocation,
        stall_number: stallOrSizeValue,
        phone: phone.trim(),
        description: farmSizeClean ? `${businessType} • Farm Size: ${farmSizeClean}` : businessType,
        logo_url: resolvedLogo,
        owner_photo_url: ownerPhotoUrl || null,
        cac_certificate_url: cacCertificateUrl || null,
        cac_verified: false,
        status: 'pending',
        is_approved: false,
        ...(matchedVendorBranch
          ? {
              vendorBranch: matchedVendorBranch.branchCode,
              vendorBranchId: matchedVendorBranch.id,
              vendorBranchName: matchedVendorBranch.branchName,
            }
          : {}),
        ...(resolvedReferredById
          ? {
              referredByStaffId: resolvedReferredById,
              referredByStaffCode: resolvedReferredByCode,
              referredBy: resolvedReferredById,
              referred_by: resolvedReferredById,
              referredByCode: resolvedReferredByCode,
            }
          : {
              referredByStaffId: null,
              referredByStaffCode: null,
            }),
      };

      // Schema-adaptive insert into public.shops: strip only missing columns if DB migration hasn't run yet
      let insertedShop: any = null;
      let shopErr: any = null;
      const attemptPayload: Record<string, any> = { ...fullShopPayload };

      for (let attempt = 0; attempt < 6; attempt++) {
        const res = await supabase
          .from('shops')
          .insert(attemptPayload)
          .select()
          .single();
        insertedShop = res.data;
        shopErr = res.error;
        if (!shopErr) break;

        const errMsg = String(shopErr.message || '');
        const isSchemaMissing =
          String(shopErr.code || '') === '42703' ||
          String(shopErr.code || '') === 'PGRST204' ||
          errMsg.toLowerCase().includes('column') ||
          errMsg.toLowerCase().includes('schema cache');
        if (!isSchemaMissing) break;

        const m1 = errMsg.match(/Could not find the '([^']+)' column/i);
        const m2 = errMsg.match(/column "([^"]+)"/i);
        const missingCol = m1?.[1] || m2?.[1];
        if (missingCol && missingCol in attemptPayload) {
          delete attemptPayload[missingCol];
          continue;
        }

        // Last resort core payload
        const retry = await supabase
          .from('shops')
          .insert({
            owner_id: targetOwnerId,
            name: shopName.trim(),
            market: fullMarketString,
            phone: phone.trim(),
            description: businessType,
            status: 'pending',
            is_approved: false,
          })
          .select()
          .single();
        insertedShop = retry.data;
        shopErr = retry.error;
        break;
      }

      if (shopErr) {
        console.error('Shop insert error:', shopErr);
        setError(shopErr.message || 'Could not complete registration.');
        setIsSubmitting(false);
        return;
      }

      // Persist category + RC number + sellingLocation supplement locally too (guarantees immediate UI fidelity)
      if (insertedShop?.id) {
        setRegisteredShopId(String(insertedShop.id));
        if (resolvedReferredById) {
          saveVendorStaffReferralSupplement({
            shopId: String(insertedShop.id),
            shopName: shopName.trim(),
            ownerName: ownerName.trim(),
            phone: phone.trim(),
            state: selectedState,
            status: 'pending',
            referredBy: resolvedReferredById,
            referredByCode: resolvedReferredByCode || undefined,
            created: new Date().toISOString(),
          });
        }
        if (matchedVendorBranch) {
          saveVendorBranchSupplement({
            shopId: String(insertedShop.id),
            shopName: shopName.trim(),
            state: selectedState,
            vendorBranch: matchedVendorBranch.branchCode,
            vendorBranchId: matchedVendorBranch.id,
            vendorBranchName: matchedVendorBranch.branchName,
            branchCode: matchedVendorBranch.branchCode,
            created: new Date().toISOString(),
          });
        }
        saveShopCategoryMetaSupplement(String(insertedShop.id), {
          businessCategory: canonicalCategory,
          businessType,
          cacRcNumber: cleanRcNumber || undefined,
          farmSize: farmSizeClean || undefined,
          sellingLocation: cleanSellingLocation,
        });
        saveSellingLocationSupplement(`shop:${insertedShop.id}`, cleanSellingLocation);
      }
      saveShopCategoryMetaSupplement(targetOwnerId, {
        businessCategory: canonicalCategory,
        businessType,
        cacRcNumber: cleanRcNumber || undefined,
        farmSize: farmSizeClean || undefined,
        sellingLocation: cleanSellingLocation,
      });
      saveSellingLocationSupplement(`owner:${targetOwnerId}`, cleanSellingLocation);

      // 2. Also insert into public.directory_businesses so it appears in Explore Nigeria (pending Admin approval)
      await createDirectoryBusinessInSupabase({
        name: shopName.trim(),
        business_category: businessCategory,
        business_type: businessType,
        state: selectedState,
        city: cityName.trim() || selectedState,
        market_name: effectiveMarket,
        sellingLocation: cleanSellingLocation,
        selling_location: cleanSellingLocation,
        phone: phone.trim(),
        description: [stallOrSizeValue, cleanRcNumber ? `RC: ${cleanRcNumber}` : ''].filter(Boolean).join(' • '),
        price_range: priceRange.trim() || undefined,
        owner_id: targetOwnerId,
        shop_id: insertedShop?.id ? String(insertedShop.id) : undefined,
        logo_url: resolvedLogo || undefined,
        is_verified: false,
        is_active: false,
        status: 'pending',
      });

      // 3. ALSO update user role in Supabase
      try {
        await supabase
          .from('users')
          .update({ role: 'merchant_pending' })
          .eq('id', targetOwnerId);
      } catch (err) {
        console.log('Supabase user update note:', err);
      }

      // 4. Update current user state & trigger global AppContext sync
      const updatedUser = {
        ...currentUser,
        role: 'merchant_pending',
        isMerchant: false,
      };
      setCurrentUserV3(updatedUser);

      window.dispatchEvent(new CustomEvent('naznet_merchants_updated'));
      window.dispatchEvent(new CustomEvent('naznet_merchant_requests_updated'));
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));

      setIsSubmitting(false);
      setIsSubmitted(true);
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
    } catch (err: any) {
      console.error('Merchant registration error:', err);
      setError(err?.message || 'Failed to submit merchant registration. Please try again.');
      setIsSubmitting(false);
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareableLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="bg-gradient-to-r from-[#AF2EBF] to-[#791ea8] text-white px-4 py-3 flex items-center justify-between shrink-0 shadow-md">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => navigateTo('market')}
            className="p-1 rounded-full bg-white/20 hover:bg-white/30 text-white transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-sm font-black text-white flex items-center gap-1.5">
              <Store className="w-4 h-4" />
              <span>Merchant Registration</span>
            </h1>
            <p className="text-[10px] text-purple-200">Sell on Naznet Multi-Vendor Market</p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-white/20 text-white border border-white/30">
          Escrow Protected
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Banner */}
        <div className="bg-gradient-to-br from-purple-900 to-indigo-950 text-white p-4 rounded-3xl shadow-md relative overflow-hidden">
          <div className="absolute right-0 bottom-0 translate-x-4 translate-y-4 opacity-15">
            <Store className="w-32 h-32" />
          </div>
          <div className="relative z-10 space-y-1.5">
            <span className="px-2 py-0.5 rounded-full bg-[#AF2EBF] text-[9px] font-black uppercase tracking-wider">
              100% Escrow Marketplace
            </span>
            <h2 className="text-base font-black">Open Your Naznet Market Store</h2>
            <p className="text-xs text-purple-200">
              Reach thousands of buyers in Abuja, Jos, Lagos & nationwide. Direct sales with physical store pickup or home delivery.
            </p>
            <div className="pt-1 flex items-center gap-3 text-[10px] text-purple-300 font-semibold">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Secret Key Protection</span>
              </span>
              <span className="flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-amber-300" />
                <span>Dedicated /store/ URL</span>
              </span>
            </div>
          </div>
        </div>

        {/* Pending Approval Screen */}
        {isSubmitted ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-xl text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full mx-auto flex items-center justify-center shadow-md shadow-amber-500/20">
              <Clock className="w-9 h-9" />
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                <Clock className="w-3 h-3" />
                <span>Pending Admin Approval</span>
              </span>
              <h3 className="text-base font-black text-slate-900">Waiting for Admin Approval</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Your shop <strong>{shopName}</strong> is waiting for Admin Approval. You will be notified in 24 hours. You cannot add products yet.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl text-left space-y-2 text-xs">
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>Business Category:</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${categoryTheme.badgePillClass}`}>
                  {canonicalCategory}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>Registered {categoryTheme.shortNoun}:</span>
                <span className="font-bold text-slate-900">{shopName}</span>
              </div>
              {cac.trim() && (
                <div className="flex justify-between items-center text-slate-500 text-[11px]">
                  <span>CAC RC Number:</span>
                  <span className="font-mono font-black text-emerald-700">{cac.trim()}</span>
                </div>
              )}
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>Location:</span>
                <span className="font-bold text-slate-900 truncate max-w-[180px]">{location}</span>
              </div>
              {sellingLocation && (
                <div className="flex justify-between items-center text-slate-500 text-[11px]">
                  <span>Selling Location:</span>
                  <span className="font-bold text-emerald-700 truncate max-w-[180px]">{sellingLocation}</span>
                </div>
              )}
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>Owner Phone:</span>
                <span className="font-mono font-bold text-purple-700">{phone}</span>
              </div>
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>Approval Status:</span>
                <span className="font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                  Under Admin Review
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-500 text-[11px]">
                <span>Assigned Store URL:</span>
                <span className="font-mono text-slate-800 text-[10px]">
                  /store/{shopName.replace(/[^a-zA-Z0-9]/g, '') || 'Shop'}
                </span>
              </div>
            </div>

            {/* Shareable Referral Link */}
            <div className="p-3 bg-purple-50 rounded-2xl border border-purple-200 text-left space-y-1.5">
              <span className="text-[10px] font-bold text-purple-900 uppercase tracking-wider block">
                Shareable Merchant Invite Link:
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareableLink}
                  className="w-full bg-white border border-purple-200 rounded-xl px-2.5 py-1.5 text-[11px] font-mono text-purple-900 focus:outline-none"
                />
                <button
                  onClick={handleCopyLink}
                  className="px-3 py-1.5 bg-[#AF2EBF] hover:bg-[#9722a5] text-white rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer shrink-0"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

            <div className="pt-2 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSingleShopTarget({
                    shopId: registeredShopId || undefined,
                    shopName: shopName.trim(),
                    ownerId: currentUser.id ? String(currentUser.id) : null,
                    ownerName: ownerName.trim(),
                    ownerPhotoUrl: ownerPhotoUrl || null,
                    logoUrl: logoUrl || null,
                    cacCertificateUrl: cacCertificateUrl || null,
                    cacRcNumber: cac.trim() || null,
                    cacVerified: false,
                    businessCategory: canonicalCategory,
                    stallNumber: businessCategory === 'farm' && farmSize.trim() ? `${location.trim()} • ${farmSize.trim()}` : stallNumber.trim() || location.trim(),
                    marketName: businessCategory === 'market' ? (marketName === '__other__' ? customMarketName.trim() : marketName.trim()) : location.trim(),
                    state: selectedState,
                    city: cityName.trim(),
                    sellingLocation: sellingLocation.trim() || null,
                    phone: phone.trim(),
                    description: businessType,
                    isVerified: false,
                    returnTo: 'home',
                  });
                  navigateTo(getProfileScreenForCategory(canonicalCategory));
                }}
                className={`w-full py-3 ${categoryTheme.topContainerGradient} text-white font-black rounded-xl text-xs transition shadow-md cursor-pointer flex items-center justify-center gap-2`}
              >
                <span>Preview {categoryTheme.navLabel} Page &gt;</span>
              </button>
              <button
                type="button"
                onClick={() => navigateTo('home')}
                className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs transition cursor-pointer flex items-center justify-center gap-2"
              >
                <span>Go to Home</span>
              </button>
            </div>
          </div>
        ) : (
          /* Registration Form */
          <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-3xl p-4 shadow-sm space-y-3.5 text-xs">
            <div className="border-b border-slate-100 pb-2">
              <h3 className="text-sm font-black text-slate-900">Merchant Store Details</h3>
              <p className="text-[11px] text-slate-500">Provide verified details of your physical or online store</p>
            </div>

            {error && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            {/* Business Name (Dynamic by Business Category) */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                {businessCategory === 'company'
                  ? 'Company Name'
                  : businessCategory === 'factory'
                  ? 'Factory Name'
                  : businessCategory === 'farm'
                  ? 'Farm Name'
                  : 'Shop Name'}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                {businessCategory === 'company' ? (
                  <Building2 className="w-4 h-4 text-[#0B4F9C] absolute left-3 top-1/2 -translate-y-1/2" />
                ) : businessCategory === 'factory' ? (
                  <Factory className="w-4 h-4 text-slate-600 absolute left-3 top-1/2 -translate-y-1/2" />
                ) : businessCategory === 'farm' ? (
                  <Sprout className="w-4 h-4 text-[#2E7D32] absolute left-3 top-1/2 -translate-y-1/2" />
                ) : (
                  <Store className="w-4 h-4 text-[#FF7A00] absolute left-3 top-1/2 -translate-y-1/2" />
                )}
                <input
                  type="text"
                  placeholder={
                    businessCategory === 'company'
                      ? 'e.g. Naznet Foods Ltd'
                      : businessCategory === 'factory'
                      ? 'e.g. Northern Flour Mills Factory'
                      : businessCategory === 'farm'
                      ? 'e.g. Green Valley Agro Farm'
                      : 'e.g. Aisha Phones & Accessories'
                  }
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                />
              </div>
            </div>

            {/* Owner / Director / Manager Name */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                {businessCategory === 'company'
                  ? 'Company Director / Owner Full Name'
                  : businessCategory === 'factory'
                  ? 'Factory Manager / Owner Full Name'
                  : businessCategory === 'farm'
                  ? 'Farm Owner Full Name'
                  : 'Owner Full Name'}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="e.g. Aisha Bello"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                />
              </div>
            </div>

            {/* Phone Number */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                Naznet Phone Number <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  placeholder="080XXXXXXXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                />
              </div>
              <span className="text-[10px] text-slate-500 mt-0.5 block">
                Your Naznet account wallet will be connected to receive customer escrow payments.
              </span>
            </div>

            {/* Business Category & Type (Market Shop / Company / Factory / Farm) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  Business Category <span className="text-rose-500">*</span>
                </label>
                <select
                  value={businessCategory}
                  onChange={(e) => {
                    const cat = e.target.value as DirectoryCategory;
                    setBusinessCategory(cat);
                    setBusinessType(getBusinessTypesForCategory(cat)[0]);
                    setError(null);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                >
                  <option value="market">Market Shop</option>
                  <option value="company">Company</option>
                  <option value="factory">Factory</option>
                  <option value="farm">Farm</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  Business Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                >
                  {getBusinessTypesForCategory(businessCategory).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* CAC RC Number Field (Directly below Business Category — Required for Company / Factory / Farm, Optional for Market Shop) */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                CAC RC Number (e.g. RC 1234567){' '}
                {isRcRequired ? (
                  <span className="text-rose-500">*</span>
                ) : (
                  <span className="text-slate-400 font-normal">(optional for Market Shop)</span>
                )}
              </label>
              <div className="relative">
                <FileText className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="e.g. RC 1823456"
                  value={cac}
                  onChange={(e) => setCac(e.target.value)}
                  required={isRcRequired}
                  className={`w-full pl-9 pr-3 py-2 bg-slate-50 border rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:bg-white ${
                    isRcRequired && !cac.trim()
                      ? 'border-amber-300 focus:border-[#AF2EBF]'
                      : 'border-slate-200 focus:border-[#AF2EBF]'
                  }`}
                />
              </div>
              <span className="text-[10px] text-slate-500 mt-0.5 block">
                {isRcRequired
                  ? `Required for ${canonicalCategory} verification — displayed boldly under your CAC Certificate.`
                  : 'Leave empty if you do not have CAC yet (profile will show "No CAC").'}
              </span>
            </div>

            {/* State & City/LGA */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  State <span className="text-rose-500">*</span>
                </label>
                <select
                  value={selectedState}
                  onChange={(e) => {
                    setSelectedState(e.target.value);
                    setMarketName('');
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                >
                  {NIGERIA_STATES_ALL.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  {businessCategory === 'farm' ? 'Farm LGA / Area' : 'City / Area / LGA'}
                </label>
                <input
                  type="text"
                  placeholder="e.g. Wuse / Kano / Gusau"
                  value={cityName}
                  onChange={(e) => setCityName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>
            </div>

            {matchedVendorBranch && (
              <div className="px-3 py-2 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-purple-800 font-semibold flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#AF2EBF] shrink-0" />
                  <span>Nearest Naznet Branch:</span>
                </span>
                <span className="font-black text-purple-950">
                  {matchedVendorBranch.branchName} ({matchedVendorBranch.branchCode})
                </span>
              </div>
            )}

            {/* Market Name dropdown (ONLY when registering a Market Shop) */}
            {businessCategory === 'market' && (
              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Market Name in {selectedState} <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={marketName}
                    onChange={(e) => setMarketName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  >
                    <option value="">-- Select Market in {selectedState} --</option>
                    {stateMarketsList.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name} ({m.city})
                      </option>
                    ))}
                    <option value="__other__">Other Market (Enter Name)</option>
                  </select>
                </div>
                {marketName === '__other__' && (
                  <input
                    type="text"
                    placeholder="Enter Market Name..."
                    value={customMarketName}
                    onChange={(e) => setCustomMarketName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  />
                )}
              </div>
            )}

            {/* Required Selling Location Field (Placed directly after Market Name in State) */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                Where do you want to sell? <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={sellingLocation}
                onChange={(e) => setSellingLocation(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
              >
                <option value="">-- Select Where You Want to Sell --</option>
                {SELLING_LOCATION_OPTIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            {/* Farm Size field (ONLY when registering a Farm) */}
            {businessCategory === 'farm' && (
              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  Farm Size <span className="text-slate-400 font-normal">(e.g. 5 Hectares)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. 5 Hectares / 10 Acres / 5,000 Birds"
                  value={farmSize}
                  onChange={(e) => setFarmSize(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                />
              </div>
            )}

            {/* Price Range */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                Typical Price Range <span className="text-slate-400 font-normal">(optional)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. ₦300 - ₦85,000"
                value={priceRange}
                onChange={(e) => setPriceRange(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>

            {/* Physical Address & Stall Number (Dynamic by Category) */}
            <div className="space-y-2">
              {businessCategory === 'market' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 mb-1">
                    Market Stall / Shop No. <span className="text-slate-400 font-normal">(shown on Shop Page)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Shop No. 12, Row B"
                    value={stallNumber}
                    onChange={(e) => setStallNumber(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-800 mb-1">
                  {businessCategory === 'company'
                    ? 'Company Address'
                    : businessCategory === 'factory'
                    ? 'Factory Address'
                    : businessCategory === 'farm'
                    ? 'Farm Location / LGA'
                    : 'Shop Address / Directions'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <textarea
                    rows={2}
                    placeholder={
                      businessCategory === 'company'
                        ? 'e.g. Plot 14 Industrial Layout, Wuse II, Abuja'
                        : businessCategory === 'factory'
                        ? 'e.g. Bompai Industrial Estate, Factory Line 4, Kano'
                        : businessCategory === 'farm'
                        ? 'e.g. Sabon Gari Farm Road, Zaria LGA, Kaduna'
                        : 'e.g. Block B Shop No 12 (Near Gate 3)'
                    }
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white"
                  />
                </div>
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Customers selecting "Pick up at {categoryTheme.shortNoun.toLowerCase()} (FREE)" will see this address.
                </span>
              </div>
            </div>

            {/* NIN/BVN for KYC */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-1">
                NIN / BVN for KYC <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="11 digits"
                maxLength={11}
                value={kycNumber}
                onChange={(e) => setKycNumber(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>

            {/* 3 Verification & Storefront Photos (Uploads to Supabase Storage "shop-docs") */}
            <div className="p-3 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-2.5">
              <div>
                <span className="block text-[11px] font-black text-purple-950">
                  Shop Verification Photos (3 Slots)
                </span>
                <span className="text-[10px] text-purple-700 block">
                  Buyers see these 3 photos on your Single Shop Page (builds trust!)
                </span>
              </div>

              {uploadNotice && (
                <p className="text-[10px] font-bold text-purple-900 bg-white border border-purple-200 px-2.5 py-1.5 rounded-lg">
                  {uploadNotice}
                </p>
              )}

              <div className="grid grid-cols-3 gap-2">
                {([
                  {
                    key: 'logo' as const,
                    label: '1. Shop Logo',
                    successMsg: 'Shop Logo Uploaded ✓',
                    url: logoUrl,
                    setter: setLogoUrl,
                  },
                  {
                    key: 'owner' as const,
                    label: '2. Owner Photo',
                    successMsg: 'Owner Photo Uploaded ✓',
                    url: ownerPhotoUrl,
                    setter: setOwnerPhotoUrl,
                  },
                  {
                    key: 'cac' as const,
                    label: '3. CAC Cert',
                    successMsg: 'CAC Uploaded - Pending Verification ✓',
                    url: cacCertificateUrl,
                    setter: setCacCertificateUrl,
                  },
                ]).map((slot) => (
                  <label
                    key={slot.key}
                    className={`relative h-24 rounded-xl border-2 border-dashed flex flex-col items-center justify-center p-1.5 text-center cursor-pointer overflow-hidden transition ${
                      slot.key === 'owner'
                        ? 'border-[#ff6b00] bg-orange-50/60'
                        : 'border-purple-300 bg-white hover:border-[#AF2EBF]'
                    }`}
                  >
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (ev) => {
                        const file = ev.target.files?.[0];
                        ev.target.value = '';
                        if (!file) return;
                        setUploadingDoc(slot.key);
                        setUploadNotice(null);
                        const uploadKey = `${currentUser.id || phone || 'vendor'}_${slot.key}`;
                        const res = await uploadShopDocumentToSupabase(uploadKey, slot.key, file);
                        setUploadingDoc(null);
                        if (res.success && res.publicUrl) {
                          slot.setter(res.publicUrl);
                          setUploadNotice(slot.successMsg);
                        } else {
                          const friendlyErr =
                            res.error && !res.error.toLowerCase().includes('bucket not found')
                              ? res.error
                              : 'Storage not set up yet. Please contact Admin or try again.';
                          setUploadNotice(friendlyErr);
                        }
                      }}
                    />
                    {slot.url ? (
                      <>
                        <img
                          src={getThumbnailUrl(slot.url)}
                          alt={slot.label}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-14 object-cover rounded-lg"
                        />
                        <span className="text-[8.5px] font-bold text-emerald-700 mt-1 truncate w-full">
                          ✓ {slot.label}
                        </span>
                      </>
                    ) : uploadingDoc === slot.key ? (
                      <div className="flex flex-col items-center gap-1">
                        <Loader2 className="w-4 h-4 text-[#AF2EBF] animate-spin" />
                        <span className="text-[8.5px] font-bold text-purple-700">Optimizing image...</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1">
                        <Upload className="w-4 h-4 text-[#AF2EBF]" />
                        <span className="text-[9px] font-bold text-slate-700 leading-tight">
                          {slot.label}
                        </span>
                        <span className="text-[8px] text-slate-400">Any size • Auto-optimized</span>
                      </div>
                    )}
                  </label>
                ))}
              </div>
            </div>

            {/* Optional Staff Referral Code (Credits Naznet Staff who brought this vendor) */}
            <div>
              <label className="block text-[11px] font-bold text-slate-800 mb-0.5">
                Staff Referral Code <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <p className="text-[10px] text-slate-500 mb-1.5">
                If a Staff invited you, enter his code e.g <span className="font-mono font-bold text-slate-700">NZN-MKT-5001</span>
              </p>
              <input
                type="text"
                placeholder="e.g. NZN-MKT-5001 (leave empty if none)"
                value={staffReferralCode}
                onChange={(e) => setStaffReferralCode(e.target.value.toUpperCase())}
                className={`w-full px-3 py-2 bg-slate-50 border rounded-xl text-xs font-mono font-bold text-slate-900 uppercase focus:outline-none focus:bg-white ${
                  staffCodeInvalid
                    ? 'border-rose-400 focus:border-rose-500'
                    : verifiedReferrerStaff
                    ? 'border-emerald-400 focus:border-emerald-500'
                    : 'border-slate-200 focus:border-[#AF2EBF]'
                }`}
              />
              {staffCodeCheckMsg && (
                <p
                  className={`text-[10px] font-bold mt-1 ${
                    verifiedReferrerStaff ? 'text-emerald-600' : 'text-rose-500'
                  }`}
                >
                  {staffCodeCheckMsg}
                </p>
              )}
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-[46px] bg-[#AF2EBF] hover:bg-[#9722a5] disabled:opacity-60 text-white font-bold rounded-2xl shadow-md shadow-purple-900/20 transition flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Submitting Application...</span>
                  </>
                ) : (
                  <>
                    <Store className="w-4 h-4" />
                    <span>Register as Merchant</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
