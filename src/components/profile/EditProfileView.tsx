import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  User as UserIcon,
  Mail,
  Phone,
  CheckCircle2,
  Loader2,
  Copy,
  Check,
  Shield,
  Building2,
  Camera,
} from 'lucide-react';
import { CLOUDINARY_AVATARS_FOLDER, uploadImageToCloudinary } from '../../lib/cloudinary';
import { compressImageToSmallDataUrl, getThumbnailUrl } from '../../lib/imageOptimization';

import {
  getCurrentNaznetUser,
  getUsersV3,
  saveUsersV3,
  setCurrentUserV3,
  NaznetUserV3,
} from '../../utils/userStorage';

interface EditProfileViewProps {
  onBack: () => void;
}

export const EditProfileView: React.FC<EditProfileViewProps> = ({ onBack }) => {
  const { user, updateUserProfile } = useApp();

  const [current, setCurrent] = useState<NaznetUserV3>(() => getCurrentNaznetUser());
  const [fullName, setFullName] = useState(current.name || user.fullName || '');
  const [email, setEmail] = useState(current.email || user.email || '');
  const [phone, setPhone] = useState(current.phone || user.phoneNumber || '');
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl || current.avatar || '');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Sync state if current user changes
  useEffect(() => {
    const handleUpdate = () => {
      const u = getCurrentNaznetUser();
      setCurrent(u);
      setFullName(u.name || '');
      setEmail(u.email || '');
      setPhone(u.phone || '');
      if (u.avatar) setAvatarUrl(u.avatar);
    };
    window.addEventListener('naznet_users_updated', handleUpdate);
    return () => window.removeEventListener('naznet_users_updated', handleUpdate);
  }, []);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsUploadingAvatar(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      let uploadedUrl = '';
      try {
        uploadedUrl = await uploadImageToCloudinary(file, {
          folder: CLOUDINARY_AVATARS_FOLDER,
        });
      } catch {
        uploadedUrl = await compressImageToSmallDataUrl(file);
      }

      setAvatarUrl(uploadedUrl);

      const users = getUsersV3();
      const idx = users.findIndex(
        (u) =>
          u.accountNumber === current.accountNumber ||
          u.phone === current.phone
      );
      if (idx !== -1) {
        users[idx].avatar = uploadedUrl;
        saveUsersV3(users);
        setCurrentUserV3(users[idx]);
        setCurrent({ ...users[idx] });
      } else {
        const updatedCurrent = { ...current, avatar: uploadedUrl };
        setCurrentUserV3(updatedCurrent);
        setCurrent(updatedCurrent);
      }

      await updateUserProfile({ avatarUrl: uploadedUrl });
      setSuccessMessage('Profile photo updated successfully!');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch {
      setErrorMessage('Could not upload photo. Please try another image.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!fullName.trim()) {
      setErrorMessage('Full Name is required');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Valid email address is required');
      return;
    }

    setIsLoading(true);
    try {
      // 1. Update in V3 storage
      const users = getUsersV3();
      const idx = users.findIndex(
        (u) =>
          u.accountNumber === current.accountNumber ||
          u.phone === current.phone
      );

      if (idx !== -1) {
        users[idx].name = fullName.trim();
        users[idx].email = email.trim().toLowerCase();
        if (avatarUrl) users[idx].avatar = avatarUrl;
        saveUsersV3(users);
        setCurrentUserV3(users[idx]);
        setCurrent({ ...users[idx] });
      }

      // 2. Update via AppContext
      await updateUserProfile({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phoneNumber: phone.trim(),
        avatarUrl: avatarUrl || undefined,
      });

      setSuccessMessage('Profile details updated successfully!');
      setTimeout(() => {
        setSuccessMessage(null);
      }, 4000);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Error saving profile');
    } finally {
      setIsLoading(false);
    }
  };

  const copyReferral = () => {
    const code = current.referralCode || user.referralCode || 'NAZ-1000';
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code);
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const initials = (fullName || current.name || 'User')
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'NM';

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Edit Profile</h1>
        <div className="w-8"></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Avatar Card */}
        <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs flex flex-col items-center text-center">
          <label className="relative mb-2 cursor-pointer group">
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={isUploadingAvatar}
              onChange={handleAvatarUpload}
            />
            <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#AF2EBF] to-purple-600 p-0.5 shadow-md">
              <div className="w-full h-full rounded-full bg-white flex items-center justify-center font-black text-xl text-[#AF2EBF] overflow-hidden">
                {avatarUrl ? (
                  <img
                    src={getThumbnailUrl(avatarUrl)}
                    alt="Profile avatar"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initials
                )}
              </div>
            </div>
            <div className="absolute -bottom-1 -right-1 bg-[#AF2EBF] group-hover:bg-purple-700 rounded-full p-1.5 border-2 border-white shadow-sm transition">
              {isUploadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5 text-white" />
              )}
            </div>
          </label>
          {isUploadingAvatar ? (
            <span className="text-[11px] font-bold text-[#AF2EBF] animate-pulse">
              Optimizing image...
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-purple-600">
              Tap photo to change avatar
            </span>
          )}
          <span className="text-xs font-bold text-slate-800 mt-1">{fullName || current.name || 'User'}</span>
          <span className="text-[10px] text-slate-400 font-mono mt-0.5">{phone || current.phone}</span>
        </div>

        {/* Feedback Alerts */}
        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-700 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-600 font-semibold">
            {errorMessage}
          </div>
        )}

        {/* Edit Form */}
        <form onSubmit={handleSave} className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3.5">
          {/* Full Name */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Full Name
            </label>
            <div className="relative flex items-center">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter full name"
                required
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white transition"
              />
            </div>
          </div>

          {/* Email */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Email Address
            </label>
            <div className="relative flex items-center">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter email address"
                required
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#AF2EBF] focus:bg-white transition"
              />
            </div>
          </div>

          {/* Phone Number (Read-only / disabled) */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Phone Number
            </label>
            <div className="relative flex items-center">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="tel"
                value={phone}
                disabled
                className="w-full pl-10 pr-4 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-slate-500 cursor-not-allowed transition font-mono"
              />
            </div>
          </div>

          {/* Referral Code (Read-only) */}
          <div className="pt-1 border-t border-slate-100">
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Your Referral Code
            </label>
            <div className="flex items-center justify-between p-2.5 bg-purple-50/70 border border-purple-100 rounded-xl">
              <span className="font-mono font-bold text-xs text-[#AF2EBF]">
                {current.referralCode || user.referralCode || 'NAZ-1000'}
              </span>
              <button
                type="button"
                onClick={copyReferral}
                className="text-[11px] font-bold text-[#AF2EBF] hover:underline flex items-center gap-1 cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* Paystack Virtual Account Info (Single Source of Truth) */}
          <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200/70 flex items-center gap-2.5 text-xs">
            <Building2 className="w-4 h-4 text-[#AF2EBF] shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 font-medium block">
                Paystack Virtual Account
              </span>
              <span className="font-mono font-bold text-slate-800 block">
                {user.paystack_account_number || current.paystack_account_number || 'Coming Soon'}
              </span>
              <span className="text-[10px] text-cyan-700 font-medium block">
                {user.paystack_account_number || current.paystack_account_number
                  ? `${user.paystack_bank_name || current.paystack_bank_name || 'Wema Bank'} • ${
                      user.paystack_account_name || current.paystack_account_name || `NAZNET - ${(user.fullName || current.name || 'USER').toUpperCase()}`
                    }`
                  : 'Virtual Account coming soon — use Card Payment in Fund Wallet.'}
              </span>
            </div>
          </div>

          {/* Save Button */}
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3.5 rounded-2xl bg-[#AF2EBF] hover:bg-purple-800 active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>SAVING CHANGES...</span>
              </>
            ) : (
              <span>SAVE PROFILE CHANGES</span>
            )}
          </button>
        </form>

      </div>

      <BottomNav />
    </div>
  );
};
