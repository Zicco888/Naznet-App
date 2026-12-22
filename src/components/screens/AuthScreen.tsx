import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ForgotPasswordDialog } from '../modals/ForgotPasswordDialog';
import emailjs from '@emailjs/browser';
import { sendRealOTP as sendRealOTPHelper } from '../../lib/emailjs';
import {
  pbDb as supabase,
  PB_SUPERUSER_TOKEN_STORAGE_KEY,
  PB_USERS_SCHEMA_READY_STORAGE_KEY,
} from '../../lib/pocketbaseClient';
import { isSelfReferral, findOwnerByCode, findOwnerByCodeInSupabase, ReferrerUser } from '../../utils/referralStorage';
import { setLoginTime, setLastActiveTime, setAppLockPassword } from '../../utils/appLockStorage';
import {
  consumePostLoginRedirect,
  peekAuthPromptMessage,
  clearAuthPromptMessage,
} from '../../utils/platform';
import { PWAInstallButton } from '../common/PWAInstallButton';

import {
  Mail,
  User as UserIcon,
  Phone,
  Gift,
  Loader2,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';

export const AuthScreen: React.FC = () => {
  const {
    navigateTo,
    loginWithSupabase,
    registerUser,
    registerWithSupabase,
    isAuthLoading,
    authMode,
    setAuthMode,
  } = useApp();

  // Default to 'register' when arriving via /register or ?ref=NAZ-XXXXXX link; otherwise 'login'
  const [authTab, setAuthTab] = useState<'login' | 'register'>(() => {
    try {
      const path = window.location.pathname.toLowerCase();
      const ref = new URLSearchParams(window.location.search).get('ref');
      if (path === '/register' || path === '/signup' || Boolean(ref && ref.trim())) {
        return 'register';
      }
    } catch {}
    return authMode || 'login';
  });

  // Keep tab and authTab synchronized
  const tab = authTab;
  const setTab = (newTab: 'login' | 'register') => {
    setAuthTab(newTab);
    setAuthMode(newTab);
    try {
      sessionStorage.setItem('naznet_auth_tab', newTab);
    } catch {}
  };

  // Form fields - all empty strings
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [isUrlReferral, setIsUrlReferral] = useState(false);
  const [referrerInfo, setReferrerInfo] = useState<ReferrerUser | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [authPromptNotice, setAuthPromptNotice] = useState<string | null>(() => peekAuthPromptMessage());

  // Sync with authMode from context
  useEffect(() => {
    if (authMode) {
      setAuthTab(authMode);
    }
  }, [authMode]);

  // On Logout: Clear Full Name, Email, Phone, Password, and set authTab to 'login'
  useEffect(() => {
    const handleLogoutReset = () => {
      setAuthTab('login');
      setAuthMode('login');
      try {
        sessionStorage.setItem('naznet_auth_tab', 'login');
      } catch {}
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setLoginEmail('');
      setLoginPassword('');
      setErrorMessage(null);
      setSuccessMessage(null);
    };

    window.addEventListener('naznet_auth_logout', handleLogoutReset);
    return () => window.removeEventListener('naznet_auth_logout', handleLogoutReset);
  }, [setAuthMode]);

  // Forgot Password modal state & EmailJS OTP
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [snackBarMessage, setSnackBarMessage] = useState<string | null>(null);

  // Auto-dismiss SnackBar after 6 seconds
  useEffect(() => {
    if (snackBarMessage) {
      const timer = setTimeout(() => {
        setSnackBarMessage(null);
      }, 6000);
      return () => clearTimeout(timer);
    }
  }, [snackBarMessage]);

  // Auto-detect referral code from URL parameter: ?ref=NAZ-483920
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref');
      if (ref) {
        const cleanRef = ref.trim().toUpperCase();
        setReferralCode(cleanRef);
        setIsUrlReferral(true);
        setAuthTab('register');
        setAuthMode('register');
        sessionStorage.setItem('pending_ref', cleanRef);
        const owner = findOwnerByCode(cleanRef);
        if (owner) {
          setReferrerInfo(owner);
        } else {
          findOwnerByCodeInSupabase(cleanRef)
            .then((dbOwner) => {
              if (dbOwner) setReferrerInfo(dbOwner);
            })
            .catch(() => {});
        }
      } else {
        const stored = sessionStorage.getItem('pending_ref');
        if (stored) {
          const cleanRef = stored.trim().toUpperCase();
          setReferralCode(cleanRef);
          const owner = findOwnerByCode(cleanRef);
          if (owner) {
            setReferrerInfo(owner);
          }
        }
      }
    } catch {}
  }, []);

  // Live validate code exists in PocketBase whenever referralCode state changes
  useEffect(() => {
    if (!referralCode.trim()) {
      setReferrerInfo(null);
      return;
    }
    const cleanRef = referralCode.trim().toUpperCase();
    const cachedOwner = findOwnerByCode(cleanRef);
    if (cachedOwner) {
      setReferrerInfo(cachedOwner);
      return;
    }
    let cancelled = false;
    findOwnerByCodeInSupabase(cleanRef)
      .then((dbOwner) => {
        if (!cancelled) setReferrerInfo(dbOwner);
      })
      .catch(() => {
        if (!cancelled) setReferrerInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [referralCode]);

  // Real EmailJS sendRealOTP function
  async function sendRealOTP(userEmail: string) {
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    console.log("Sending OTP", otp, "to", userEmail);
    try {
      const client = (typeof window !== 'undefined' && (window as any).emailjs) || emailjs;
      const res = await client.send("service_6voiadd", "template_l5ce2xw", {
        email: userEmail,
        passcode: otp,
        time: "15 minutes"
      });
      console.log("EmailJS success", res);
      localStorage.setItem("naznet_otp", otp);
      localStorage.setItem("naznet_otp_email", userEmail);

      // Sync to Supabase users table
      try {
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await supabase
          .from('users')
          .update({ otp_code: otp, otp_expires_at: expiresAt })
          .eq('email', userEmail);
      } catch (dbErr) {
        console.log("Supabase OTP sync note:", dbErr);
      }

      if (typeof window !== 'undefined' && window.alert) {
        try { window.alert("OTP sent to " + userEmail); } catch {}
      }
      return otp;
    } catch(e: any) {
      console.error(e);
      if (typeof window !== 'undefined' && window.alert) {
        try { window.alert("Failed to send: " + (e?.text || e?.message || e)); } catch {}
      }
      throw e;
    }
  }

  // User clicked Forgot Password: call sendRealOTP(userEmail). No fake modal until email sent!
  const [isSendingOtp, setIsSendingOtp] = useState(false);

  const handleForgotPasswordClick = async () => {
    setErrorMessage(null);
    const candidateEmail = (tab === 'register' ? email : loginEmail).trim().toLowerCase();

    // If user has not yet entered an email, open Step 1 in dialog to prompt for email
    if (!candidateEmail || !candidateEmail.includes('@')) {
      setForgotEmail('');
      setForgotOtp('');
      setForgotStep(1);
      setIsForgotModalOpen(true);
      return;
    }

    // Email is entered: send real OTP directly before opening step 2 modal
    setIsSendingOtp(true);
    try {
      const otp = await sendRealOTP(candidateEmail);
      if (otp) {
        setForgotEmail(candidateEmail);
        setForgotOtp(otp);
        setForgotStep(2);
        setIsForgotModalOpen(true);
        setSnackBarMessage(`✅ OTP sent to ${candidateEmail}`);
      }
    } catch (err: any) {
      setErrorMessage("Failed to send: " + (err?.text || err?.message || "Check email settings"));
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim();
    const cleanPass = password.trim();
    const cleanRef = referralCode.trim();

    if (!cleanName) {
      setErrorMessage('Please enter your full name');
      return;
    }
    if (!cleanEmail) {
      setErrorMessage('Please enter your email address');
      return;
    }
    if (!cleanPhone) {
      setErrorMessage('Please enter your phone number');
      return;
    }
    if (!cleanPass) {
      setErrorMessage('Please enter a password');
      return;
    }
    if (cleanPass.length < 8) {
      setErrorMessage('Password must be at least 8 characters');
      return;
    }

    try {
      // Clear stale local session keys before creating the fresh PocketBase account
      // while preserving the one-time saved PocketBase Admin token, schema flag, and post-login redirect
      const preservedSuToken = localStorage.getItem(PB_SUPERUSER_TOKEN_STORAGE_KEY);
      const preservedSchemaReady = localStorage.getItem(PB_USERS_SCHEMA_READY_STORAGE_KEY);
      const preservedPostLogin = sessionStorage.getItem('naznet_post_login_screen');
      localStorage.clear();
      sessionStorage.clear();
      if (preservedSuToken) {
        localStorage.setItem(PB_SUPERUSER_TOKEN_STORAGE_KEY, preservedSuToken);
      }
      if (preservedSchemaReady) {
        localStorage.setItem(PB_USERS_SCHEMA_READY_STORAGE_KEY, preservedSchemaReady);
      }
      if (preservedPostLogin) {
        sessionStorage.setItem('naznet_post_login_screen', preservedPostLogin);
      }

      const res = await registerWithSupabase({
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        password: cleanPass,
        referredBy: cleanRef || undefined,
      });

      if (res.success) {
        // Flow: Create Account (PocketBase Auth) -> PIN Setup -> Home
        sessionStorage.setItem(
          'naznet_pending_pin_user',
          JSON.stringify({
            phone: cleanPhone,
            email: cleanEmail,
            fullName: cleanName,
            id: (res as any).user?.id,
          })
        );
        setLoginTime(Date.now());
        setLastActiveTime(Date.now());
        setAppLockPassword(cleanPass);
        setLoginEmail(cleanEmail);
        setLoginPassword(cleanPass);
        navigateTo('set_pin');
      } else {
        setErrorMessage(res.error || 'Registration failed. Please try again.');
      }
    } catch (err: any) {
      console.error('[handleRegister] PocketBase registration error:', err);
      setErrorMessage(err?.message || 'Registration failed. Please try again.');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!loginEmail.trim()) {
      setErrorMessage('Please enter your email');
      return;
    }
    if (!loginPassword.trim()) {
      setErrorMessage('Please enter your password');
      return;
    }

    const res = await loginWithSupabase(loginEmail.trim(), loginPassword.trim());

    if (res.success) {
      window.dispatchEvent(new CustomEvent('naznet_users_updated'));
      setLoginTime(Date.now());
      setLastActiveTime(Date.now());
      if (loginPassword.trim()) {
        setAppLockPassword(loginPassword.trim());
      }

      if (res.isFrozen) {
        navigateTo('frozen');
        return;
      }

      // Check user transaction_pin (or pin_hash / pin) strictly from PocketBase
      const savedPin = String(
        res.user?.transaction_pin || res.user?.pin_hash || res.user?.pin || ''
      ).trim();
      const hasPin = savedPin.length >= 4;

      if (!hasPin) {
        // Show PIN Setup ONLY when transaction_pin is empty in PocketBase
        sessionStorage.setItem(
          'naznet_pending_pin_user',
          JSON.stringify({
            phone: res.user?.phone || '',
            email: res.user?.email || loginEmail.trim(),
            fullName: res.user?.full_name || res.user?.name || '',
            id: res.user?.id,
          })
        );
        navigateTo('set_pin');
      } else {
        sessionStorage.removeItem('naznet_pending_pin_user');
        const returnScreen = consumePostLoginRedirect();
        navigateTo(returnScreen || 'home');
      }
    } else {
      console.log('PocketBase login error:', res.error);
      setErrorMessage(res.error || 'Invalid email or password.');
    }
  };

  return (
    <div className="relative flex flex-col h-full min-h-[640px] bg-white text-slate-800 p-4 sm:p-5 overflow-y-auto">
      <PhoneStatusBar />

      {/* SnackBar Notification */}
      {snackBarMessage && (
        <div className="sticky top-2 z-40 mb-3 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center justify-between gap-3 border border-slate-700 animate-in fade-in slide-in-from-top-3 duration-300">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-semibold text-slate-100">{snackBarMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSnackBarMessage(null)}
            className="text-slate-400 hover:text-white p-1 rounded-md text-xs transition"
          >
            ✕
          </button>
        </div>
      )}

      {/* Brand Header */}
      <div className="flex flex-col items-center justify-center pt-2 pb-2">
        <img
          src="/naznet-nn-icon.png"
          alt="Naznet"
          draggable={false}
          className="w-16 h-16 object-contain rounded-[18px] bg-white shadow-md shadow-orange-500/15 select-none"
        />
        <h1 className="text-xl font-black text-slate-900 mt-2 tracking-tight">
          {tab === 'register' ? 'Create Account' : 'Welcome Back'}
        </h1>
        <p className="text-xs text-slate-500 font-medium text-center mt-0.5">
          {tab === 'register'
            ? 'Fast VTU data, bill payments & instant commissions'
            : 'Sign in to access your wallet & referral balance'}
        </p>
      </div>

      {/* Clean Fintech Tab Switcher */}
      <div className="bg-slate-100 p-1 rounded-2xl flex items-center mb-3">
        <button
          type="button"
          onClick={() => {
            setTab('register');
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
          className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${
            tab === 'register'
              ? 'bg-[#4F2EBF] text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Register
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('login');
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
          className={`flex-1 py-2 text-xs font-bold rounded-xl transition-all ${
            tab === 'login'
              ? 'bg-[#4F2EBF] text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Sign In
        </button>
      </div>

      {/* Success Message if any */}
      {successMessage && (
        <div className="mb-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-start gap-2 animate-in fade-in duration-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Checkout / EasyBuy Auth Prompt Notice */}
      {authPromptNotice && (
        <div className="mb-3 p-3 rounded-xl bg-purple-50 border border-purple-200 text-[#4F2EBF] text-xs font-semibold flex items-start justify-between gap-2">
          <span>{authPromptNotice}</span>
          <button
            type="button"
            onClick={() => {
              clearAuthPromptMessage();
              setAuthPromptNotice(null);
            }}
            className="text-purple-400 hover:text-[#4F2EBF] font-bold shrink-0"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* Error Message if any */}
      {errorMessage && (
        <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
          <span className="shrink-0 font-bold">⚠️</span>
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Forms */}
      {tab === 'register' ? (
        <form onSubmit={handleRegister} className="space-y-2.5">
          {/* Full Name */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Full Name</label>
            <div className="relative flex items-center">
              <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="text"
                placeholder="Enter your full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
              />
            </div>
          </div>

          {/* Email Address */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Email Address</label>
            <div className="relative flex items-center">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="email"
                placeholder="Enter your email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
              />
            </div>
          </div>

          {/* Phone Number */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Phone Number</label>
            <div className="relative flex items-center">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="tel"
                placeholder="08012345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
              />
            </div>
          </div>

          {/* Password field - placed after Phone Number, before Referral Code */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Password</label>
            <div className="relative flex items-center">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Min. 8 characters"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full pl-10 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 text-slate-400 hover:text-slate-600 transition"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Referral Code (Optional) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-bold text-slate-700">
                Referral Code <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              {isUrlReferral && (
                <span className="text-[10px] text-[#4F2EBF] font-bold bg-purple-50 px-2 py-0.5 rounded-md border border-purple-100">
                  Auto-filled from link
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <Gift className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="text"
                placeholder="e.g., NAZ-169910"
                value={referralCode}
                readOnly={isUrlReferral}
                onChange={(e) => {
                  if (!isUrlReferral) {
                    setReferralCode(e.target.value.toUpperCase());
                  }
                }}
                className={`w-full pl-10 pr-10 py-2.5 rounded-xl text-xs font-mono font-bold uppercase transition ${
                  isUrlReferral
                    ? 'bg-slate-100 text-slate-700 border border-slate-300 cursor-not-allowed'
                    : 'bg-slate-50 border border-slate-200 text-[#4F2EBF] focus:outline-none focus:border-[#4F2EBF] focus:bg-white'
                }`}
              />
              {(referrerInfo || (isUrlReferral && referralCode.trim())) && (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 absolute right-3 shrink-0" />
              )}
            </div>

            {/* Referred By Banner (Always shown when ?ref= is provided in URL or matched in PocketBase) */}
            {(isUrlReferral && referralCode.trim()) || referrerInfo ? (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1.5 rounded-xl border border-emerald-200 animate-in fade-in duration-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  Referred by <strong className="font-mono">{referralCode.trim().toUpperCase()}</strong>
                  {referrerInfo?.fullName ? ` (${referrerInfo.fullName})` : ''}
                </span>
              </div>
            ) : (
              referralCode.trim().length >= 8 && (
                <div className="text-[11px] text-amber-600 font-medium px-1">
                  Referral code not recognized. You can still register without it.
                </div>
              )
            )}
          </div>

          {/* CREATE ACCOUNT Button */}
          <button
            type="submit"
            disabled={isAuthLoading}
            className="w-full py-3 mt-1.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {isAuthLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>CREATING ACCOUNT...</span>
              </>
            ) : (
              <>
                <span>CREATE ACCOUNT</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
          {/* Link: Already have account? Sign In */}
          <div className="pt-3 pb-1 flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <span>Already have account?</span>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="font-bold text-[#4F2EBF] hover:underline cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleLogin} className="space-y-3">
          {/* Email / Phone / Account Number field */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Phone Number, Email, or Account Number
            </label>
            <div className="relative flex items-center">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type="text"
                placeholder="Enter phone, account, or email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
              />
            </div>
          </div>

          {/* Password field */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">Password</label>
            <div className="relative flex items-center">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                type={showLoginPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
                className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword(!showLoginPassword)}
                className="absolute right-3 text-slate-400 hover:text-slate-600 transition"
              >
                {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* SIGN IN Button */}
          <button
            type="submit"
            disabled={isAuthLoading}
            className="w-full py-3.5 mt-2 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
          >
            {isAuthLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>SIGNING IN...</span>
              </>
            ) : (
              <>
                <span>SIGN IN</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {/* In Sign In tab, below SIGN IN button: TextButton centered: "Forgot Password? Reset here" - Small, color #6B7280, underline */}
          <div className="pt-2 flex justify-center">
            <button
              type="button"
              onClick={handleForgotPasswordClick}
              className="text-xs text-[#6B7280] underline hover:text-[#4F2EBF] transition font-medium cursor-pointer"
            >
              Forgot Password? Reset here
            </button>
          </div>

          {/* Link: Don't have account? Register */}
          <div className="pt-3 pb-1 flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <span>Don't have account?</span>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="font-bold text-[#4F2EBF] hover:underline cursor-pointer"
            >
              Register
            </button>
          </div>
        </form>
      )}

      {/* Guest Browsing (hidden on direct referral registration links so guests see only Register) */}
      {!(tab === 'register' && isUrlReferral) && (
        <div className="pt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => navigateTo('market')}
              className="py-2.5 px-3 rounded-2xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[#4F2EBF] font-black text-[11px] transition flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>Browse Market</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => navigateTo('easybuy')}
              className="py-2.5 px-3 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-black text-[11px] transition flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>Browse EasyBuy</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
          <PWAInstallButton variant="card" />
        </div>
      )}

      {/* Staff Portal Login link */}
      <div className="mt-auto pt-4 flex flex-col items-center gap-2 text-center">
        <a
          href="/staff-login"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              try {
                window.history.pushState(null, '', '/staff-login');
              } catch {}
              navigateTo('staff_login');
            }
          }}
          className="text-[11px] font-bold text-slate-500 hover:text-[#4F2EBF] transition underline cursor-pointer"
        >
          Naznet Staff Portal Login (Staff Code / Phone)
        </a>
        <div className="text-[10px] text-slate-400 font-medium">
          <span>Same Account on Web &amp; Android APK • Powered by Naznet Data Sub</span>
        </div>
      </div>

      {/* 2-Step OTP Forgot Password Dialog with EmailJS Integration */}
      <ForgotPasswordDialog
        isOpen={isForgotModalOpen}
        initialEmail={forgotEmail}
        initialStep={forgotStep}
        initialOtp={forgotOtp}
        onClose={() => setIsForgotModalOpen(false)}
        onShowSnackBar={(msg) => setSnackBarMessage(msg)}
        onSuccess={(resetEmail, newPwd) => {
          setLoginEmail(resetEmail);
          setLoginPassword(newPwd);
          setTab('login');
        }}
      />
    </div>
  );
};
