import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import {
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Clock,
  Upload,
  Camera,
  Check,
  Lock,
  ChevronRight,
  Sparkles,
  Building2,
  FileText,
  UserCheck,
  Eye,
  EyeOff,
  Info,
  Loader2,
} from 'lucide-react';
import {
  getUserKyc,
  verifyBvnIdentity,
  verifyNinAndSelfie,
  UserKycRecord,
  TIER_LIMITS,
  maskIdentityNumber,
} from '../../utils/kycStorage';
import { getCurrentNaznetUser } from '../../utils/userStorage';
import { compressImageToSmallDataUrl } from '../../lib/imageOptimization';
import { uploadImageToCloudinary } from '../../lib/cloudinary';

interface KycVerificationViewProps {
  onBack: () => void;
}

export const KycVerificationView: React.FC<KycVerificationViewProps> = ({ onBack }) => {
  const { user } = useApp();
  const currentUserObj = getCurrentNaznetUser();
  const phone = currentUserObj.phone || user.phoneNumber || '';

  const [kycData, setKycData] = useState<UserKycRecord>(() => getUserKyc(phone));

  // Tier 2 Form State (BVN)
  const [bvnInput, setBvnInput] = useState('');
  const [bvnDob, setBvnDob] = useState('1995-05-12');
  const [isVerifyingBvn, setIsVerifyingBvn] = useState(false);
  const [bvnError, setBvnError] = useState<string | null>(null);
  const [bvnSuccess, setBvnSuccess] = useState<string | null>(null);

  // Tier 3 Form State (NIN + ID + Selfie)
  const [ninInput, setNinInput] = useState('');
  const [idPhotoPreview, setIdPhotoPreview] = useState<string | null>(null);
  const [selfiePreview, setSelfiePreview] = useState<string | null>(null);
  const [uploadingKycField, setUploadingKycField] = useState<'id' | 'selfie' | null>(null);
  const [isVerifyingNin, setIsVerifyingNin] = useState(false);
  const [ninError, setNinError] = useState<string | null>(null);
  const [ninSuccess, setNinSuccess] = useState<string | null>(null);

  // Active Tab / Card selection
  const [expandedTier, setExpandedTier] = useState<number | null>(null);

  useEffect(() => {
    const handleUpdate = () => {
      setKycData(getUserKyc(phone));
    };
    window.addEventListener('naznet_kyc_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('naznet_kyc_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [phone]);

  // Handle BVN Submit
  const handleVerifyBvn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBvnError(null);
    setBvnSuccess(null);

    const clean = bvnInput.replace(/\D/g, '');
    if (clean.length !== 11) {
      setBvnError('Please enter a valid 11-digit Bank Verification Number (BVN)');
      return;
    }
    if (!bvnDob) {
      setBvnError('Please select your Date of Birth as registered on your BVN');
      return;
    }

    setIsVerifyingBvn(true);
    try {
      const res = await verifyBvnIdentity(phone, clean, bvnDob);
      if (res.success && res.record) {
        setKycData(res.record);
        setBvnSuccess(res.message);
        setBvnInput('');
        setExpandedTier(null);
      } else {
        setBvnError(res.message);
      }
    } catch {
      setBvnError('Failed to verify BVN. Please try again.');
    } finally {
      setIsVerifyingBvn(false);
    }
  };

  // Handle Photo / File input (auto-compress to max 1000px, JPEG/WebP 80%, <300KB, fallback to original)
  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (url: string) => void,
    fieldKey: 'id' | 'selfie'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setUploadingKycField(fieldKey);
      try {
        let uploadedUrl = '';
        try {
          uploadedUrl = await uploadImageToCloudinary(file, { folder: 'naznet/kyc' });
        } catch {
          uploadedUrl = await compressImageToSmallDataUrl(file);
        }
        setter(uploadedUrl);
      } catch {
        // ignore invalid image
      } finally {
        setUploadingKycField((prev) => (prev === fieldKey ? null : prev));
      }
    }
  };

  // Handle NIN & Biometric Submit
  const handleVerifyNin = async (e: React.FormEvent) => {
    e.preventDefault();
    setNinError(null);
    setNinSuccess(null);

    const clean = ninInput.replace(/\D/g, '');
    if (clean.length !== 11) {
      setNinError('Please enter a valid 11-digit National Identity Number (NIN)');
      return;
    }
    if (!idPhotoPreview) {
      setNinError('Please upload a photo of your National ID / Voter Card / Passport');
      return;
    }
    if (!selfiePreview) {
      setNinError('Please upload or take a clear live selfie photo');
      return;
    }

    setIsVerifyingNin(true);
    try {
      const res = await verifyNinAndSelfie(phone, clean, idPhotoPreview, selfiePreview);
      if (res.success && res.record) {
        setKycData(res.record);
        setNinSuccess(res.message);
        setNinInput('');
        setExpandedTier(null);
      } else {
        setNinError(res.message);
      }
    } catch {
      setNinError('Failed to verify NIN documents. Please try again.');
    } finally {
      setIsVerifyingNin(false);
    }
  };

  // Quick preset demo fill
  const handleFillDemoBvn = () => {
    setBvnInput('22234567890');
    setBvnDob('1994-08-20');
  };

  const handleFillDemoNin = () => {
    setNinInput('10987654321');
    setIdPhotoPreview(
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180" viewBox="0 0 300 180"><rect width="300" height="180" fill="%231e293b" rx="12"/><text x="20" y="40" fill="%23a855f7" font-size="14" font-family="sans-serif" font-weight="bold">FEDERAL REPUBLIC OF NIGERIA</text><text x="20" y="70" fill="%2394a3b8" font-size="11" font-family="sans-serif">NATIONAL IDENTITY CARD</text><rect x="20" y="85" width="60" height="70" fill="%23334155" rx="6"/><text x="100" y="105" fill="%23ffffff" font-size="12" font-weight="bold">MEMBER IDENTITY</text><text x="100" y="125" fill="%2338bdf8" font-size="11" font-mono="true">NIN: 10987654321</text></svg>'
    );
    setSelfiePreview(
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><circle cx="90" cy="90" r="90" fill="%234338ca"/><circle cx="90" cy="70" r="35" fill="%23e0e7ff"/><path d="M30 160 c10-40 40-50 60-50 s50 10 60 50" fill="%23e0e7ff"/></svg>'
    );
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      {/* Top Header */}
      <div className="flex items-center justify-between px-5 py-3.5 bg-white border-b border-slate-100 shadow-2xs">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-slate-900 tracking-tight">Identity Verification (KYC)</h1>
          <span className="text-[10px] text-purple-700 font-bold bg-purple-50 px-2 py-0.5 rounded-full border border-purple-100">
            CBN & Paystack Compliance
          </span>
        </div>
        <div className="w-8"></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Tier Status Hero Card */}
        <div className="bg-gradient-to-br from-[#1E113F] via-[#2F175C] to-[#4F2EBF] rounded-3xl p-5 text-white shadow-xl shadow-purple-900/20 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-36 h-36 bg-purple-400/10 rounded-full blur-2xl pointer-events-none" />

          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-1.5 text-purple-200 text-xs font-semibold">
                <ShieldCheck className="w-4 h-4 text-purple-300" />
                <span>Current Verification Level</span>
              </div>
              <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2">
                <span>Tier {kycData.tier}</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  {kycData.tier === 1 ? 'Basic Verified' : kycData.tier === 2 ? 'BVN Verified' : 'Fully Verified (Tier 3)'}
                </span>
              </h2>
            </div>

            <div className="text-right">
              <span className="text-[10px] text-purple-200 font-medium block">Progress</span>
              <span className="text-sm font-black text-white">{kycData.tier}/3 Complete</span>
            </div>
          </div>

          {/* Progress Bar 1/3, 2/3, 3/3 */}
          <div className="mt-3.5 space-y-1.5">
            <div className="w-full h-2.5 bg-white/10 rounded-full overflow-hidden p-0.5 border border-white/15">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-emerald-300 rounded-full transition-all duration-500 shadow-sm"
                style={{ width: `${(kycData.tier / 3) * 100}%` }}
              />
            </div>
            <div className="flex justify-between text-[10px] text-purple-200 font-semibold px-0.5">
              <span className={kycData.tier >= 1 ? 'text-emerald-300 font-bold' : ''}>Tier 1 (₦50k)</span>
              <span className={kycData.tier >= 2 ? 'text-emerald-300 font-bold' : ''}>Tier 2 (₦500k)</span>
              <span className={kycData.tier >= 3 ? 'text-emerald-300 font-bold' : ''}>Tier 3 (₦5M+)</span>
            </div>
          </div>

          {/* Current Limits Banner */}
          <div className="mt-4 pt-3.5 border-t border-white/15 grid grid-cols-2 gap-3 text-left">
            <div>
              <span className="text-[10px] text-purple-300 block">Single Transfer Limit:</span>
              <span className="text-sm font-black text-white font-mono">
                ₦{TIER_LIMITS[kycData.tier].perTransaction.toLocaleString()}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-purple-300 block">Daily Withdrawal Limit:</span>
              <span className="text-sm font-black text-emerald-300 font-mono">
                {TIER_LIMITS[kycData.tier].dailyWithdrawal === Infinity
                  ? 'Unlimited Daily'
                  : `₦${TIER_LIMITS[kycData.tier].dailyWithdrawal.toLocaleString()}`}
              </span>
            </div>
          </div>
        </div>

        {/* Informational Alert */}
        <div className="p-3 bg-blue-50 border border-blue-200/80 rounded-2xl flex items-start gap-2.5 text-xs text-blue-900">
          <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed">
            As mandated by the Central Bank of Nigeria (CBN) and Paystack Payment Service regulations,
            high-value wallet transfers require BVN/NIN identity verification to prevent fraud and money laundering.
          </p>
        </div>

        {/* Verification Cards */}
        <div className="space-y-3">
          {/* TIER 1 - BASIC */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-black">
                  1
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-black text-slate-900">Tier 1 - Basic Account</h3>
                    <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded-md">
                      ACTIVE
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500">Auto-verified upon account registration</p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs font-black text-slate-900 font-mono">₦50,000</span>
                <span className="text-[10px] text-slate-400 block">per transfer</span>
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 text-[10px] text-slate-500 flex items-center justify-between">
              <span>● Daily withdrawal limit: ₦100,000</span>
              <span className="text-emerald-600 font-bold flex items-center gap-1">
                <Check className="w-3 h-3" /> Verified
              </span>
            </div>
          </div>

          {/* TIER 2 - BVN VERIFICATION */}
          <div
            className={`bg-white rounded-2xl p-4 border transition-all ${
              kycData.tier >= 2
                ? 'border-emerald-200 bg-emerald-50/20'
                : 'border-slate-200/80 hover:border-purple-300'
            } shadow-xs`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center font-black ${
                    kycData.tier >= 2
                      ? 'bg-emerald-500 text-white'
                      : 'bg-purple-100 text-[#4F2EBF]'
                  }`}
                >
                  {kycData.tier >= 2 ? <Check className="w-5 h-5 stroke-[3]" /> : '2'}
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-black text-slate-900">Tier 2 - BVN Verified</h3>
                    {kycData.tier >= 2 ? (
                      <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded-md flex items-center gap-0.5">
                        <Check className="w-2.5 h-2.5" /> VERIFIED
                      </span>
                    ) : (
                      <span className="text-[9px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded-md">
                        UPGRADE
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500">
                    {kycData.bvnVerified
                      ? `BVN: ${maskIdentityNumber(kycData.bvn)}`
                      : 'Link your 11-digit BVN & Date of Birth'}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs font-black text-slate-900 font-mono">₦500,000</span>
                <span className="text-[10px] text-slate-400 block">per transfer (₦2M daily)</span>
              </div>
            </div>

            {kycData.tier < 2 && (
              <div className="mt-3.5 pt-3 border-t border-slate-100">
                {expandedTier !== 2 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedTier(2);
                      setBvnError(null);
                      setBvnSuccess(null);
                    }}
                    className="w-full py-2.5 bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99]"
                  >
                    <span>Upgrade to Tier 2 (Verify BVN)</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <form onSubmit={handleVerifyBvn} className="space-y-3 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between pb-1">
                      <span className="text-[11px] font-bold text-slate-700">CBN BVN Identity Verification</span>
                      <button
                        type="button"
                        onClick={handleFillDemoBvn}
                        className="text-[10px] text-[#4F2EBF] font-semibold hover:underline"
                      >
                        ⚡ Fill Demo BVN
                      </button>
                    </div>

                    {bvnError && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] rounded-xl flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{bvnError}</span>
                      </div>
                    )}

                    {bvnSuccess && (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] rounded-xl flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{bvnSuccess}</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                        Bank Verification Number (11 Digits)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        placeholder="e.g. 22234567890"
                        value={bvnInput}
                        onChange={(e) => setBvnInput(e.target.value.replace(/\D/g, '').slice(0, 11))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-[#4F2EBF]"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                        Date of Birth (as registered on BVN)
                      </label>
                      <input
                        type="date"
                        value={bvnDob}
                        onChange={(e) => setBvnDob(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:outline-none focus:border-[#4F2EBF]"
                        required
                      />
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setExpandedTier(null)}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isVerifyingBvn}
                        className="flex-1 py-2.5 bg-[#4F2EBF] hover:bg-purple-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99] disabled:opacity-50"
                      >
                        {isVerifyingBvn ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying BVN...</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Verify BVN & Upgrade</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>

          {/* TIER 3 - NIN + SELFIE VERIFICATION */}
          <div
            className={`bg-white rounded-2xl p-4 border transition-all ${
              kycData.tier >= 3
                ? 'border-emerald-200 bg-emerald-50/20'
                : 'border-slate-200/80 hover:border-purple-300'
            } shadow-xs`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center font-black ${
                    kycData.tier >= 3
                      ? 'bg-emerald-500 text-white'
                      : 'bg-indigo-100 text-indigo-700'
                  }`}
                >
                  {kycData.tier >= 3 ? <Check className="w-5 h-5 stroke-[3]" /> : '3'}
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="text-xs font-black text-slate-900">Tier 3 - NIN + Biometrics</h3>
                    {kycData.tier >= 3 ? (
                      <span className="text-[9px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded-md flex items-center gap-0.5">
                        <Check className="w-2.5 h-2.5" /> FULLY VERIFIED
                      </span>
                    ) : (
                      <span className="text-[9px] bg-purple-100 text-purple-800 font-bold px-1.5 py-0.2 rounded-md">
                        UNLIMITED
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500">
                    {kycData.ninVerified
                      ? `NIN: ${maskIdentityNumber(kycData.nin)} • Photo ID Verified`
                      : 'Upload Government ID & Face Selfie'}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <span className="text-xs font-black text-slate-900 font-mono">₦5,000,000</span>
                <span className="text-[10px] text-emerald-600 font-bold block">Unlimited Daily</span>
              </div>
            </div>

            {kycData.tier < 3 && (
              <div className="mt-3.5 pt-3 border-t border-slate-100">
                {expandedTier !== 3 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedTier(3);
                      setNinError(null);
                      setNinSuccess(null);
                    }}
                    className="w-full py-2.5 bg-gradient-to-r from-purple-700 to-indigo-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99]"
                  >
                    <span>Upgrade to Tier 3 (NIN + Selfie)</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <form onSubmit={handleVerifyNin} className="space-y-3 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between pb-1">
                      <span className="text-[11px] font-bold text-slate-700">NIMC NIN & Face Match</span>
                      <button
                        type="button"
                        onClick={handleFillDemoNin}
                        className="text-[10px] text-[#4F2EBF] font-semibold hover:underline"
                      >
                        ⚡ Fill Demo Documents
                      </button>
                    </div>

                    {ninError && (
                      <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] rounded-xl flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{ninError}</span>
                      </div>
                    )}

                    {ninSuccess && (
                      <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] rounded-xl flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{ninSuccess}</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                        National Identity Number (NIN - 11 Digits)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={11}
                        placeholder="e.g. 10987654321"
                        value={ninInput}
                        onChange={(e) => setNinInput(e.target.value.replace(/\D/g, '').slice(0, 11))}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-[#4F2EBF]"
                        required
                      />
                    </div>

                    {/* ID Upload */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                        Upload Government ID Card or NIN Slip
                      </label>
                      <div className="flex items-center gap-3">
                        <label className="flex-1 border-2 border-dashed border-slate-300 hover:border-purple-400 rounded-xl p-3 flex flex-col items-center justify-center cursor-pointer bg-slate-50/50 hover:bg-purple-50/30 transition text-center">
                          {uploadingKycField === 'id' ? (
                            <>
                              <Loader2 className="w-4 h-4 text-[#4F2EBF] animate-spin mb-1" />
                              <span className="text-[10px] font-bold text-[#4F2EBF]">Optimizing image...</span>
                            </>
                          ) : (
                            <>
                              <Upload className="w-4 h-4 text-slate-400 mb-1" />
                              <span className="text-[10px] font-bold text-slate-700">Choose ID File</span>
                              <span className="text-[8px] text-slate-400">Any size • Auto-optimized</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleFileUpload(e, setIdPhotoPreview, 'id')}
                            className="hidden"
                          />
                        </label>

                        {idPhotoPreview && (
                          <div className="w-16 h-16 rounded-xl border border-slate-200 overflow-hidden shrink-0 bg-slate-100 flex items-center justify-center relative">
                            <img src={idPhotoPreview} alt="ID Preview" className="w-full h-full object-cover" />
                            <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-white text-[8px] font-bold text-center py-0.5">
                              Attached
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Selfie Upload */}
                    <div>
                      <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                        Upload or Capture Clear Selfie (Face Biometrics)
                      </label>
                      <div className="flex items-center gap-3">
                        <label className="flex-1 border-2 border-dashed border-slate-300 hover:border-purple-400 rounded-xl p-3 flex flex-col items-center justify-center cursor-pointer bg-slate-50/50 hover:bg-purple-50/30 transition text-center">
                          {uploadingKycField === 'selfie' ? (
                            <>
                              <Loader2 className="w-4 h-4 text-[#4F2EBF] animate-spin mb-1" />
                              <span className="text-[10px] font-bold text-[#4F2EBF]">Optimizing image...</span>
                            </>
                          ) : (
                            <>
                              <Camera className="w-4 h-4 text-slate-400 mb-1" />
                              <span className="text-[10px] font-bold text-slate-700">Take / Upload Selfie</span>
                              <span className="text-[8px] text-slate-400">Any size • Auto-optimized</span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            capture="user"
                            onChange={(e) => handleFileUpload(e, setSelfiePreview, 'selfie')}
                            className="hidden"
                          />
                        </label>

                        {selfiePreview && (
                          <div className="w-16 h-16 rounded-xl border border-slate-200 overflow-hidden shrink-0 bg-slate-100 flex items-center justify-center relative">
                            <img src={selfiePreview} alt="Selfie Preview" className="w-full h-full object-cover" />
                            <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-white text-[8px] font-bold text-center py-0.5">
                              Attached
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setExpandedTier(null)}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isVerifyingNin}
                        className="flex-1 py-2.5 bg-gradient-to-r from-purple-700 to-indigo-800 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.99] disabled:opacity-50"
                      >
                        {isVerifyingNin ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Verifying Biometrics...</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Submit NIN & Upgrade</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
