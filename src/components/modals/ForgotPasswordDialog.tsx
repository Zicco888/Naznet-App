import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { sendRealOTP } from '../../lib/emailjs';
import { pbDb as supabase } from '../../lib/pocketbaseClient';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  KeyRound,
  X,
  Loader2,
  AlertCircle,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';

interface ForgotPasswordDialogProps {
  isOpen: boolean;
  initialEmail?: string;
  initialStep?: 1 | 2;
  initialOtp?: string;
  onClose: () => void;
  onSuccess: (email: string, newPassword: string) => void;
  onShowSnackBar: (message: string) => void;
}

export const ForgotPasswordDialog: React.FC<ForgotPasswordDialogProps> = ({
  isOpen,
  initialEmail = '',
  initialStep = 1,
  initialOtp = '',
  onClose,
  onSuccess,
  onShowSnackBar,
}) => {
  const { sendPasswordResetOtp, verifyOtpAndResetPassword, isAuthLoading } = useApp();

  // State matching Flutter ForgotPasswordDialog
  // currentStep = 1 (email only), 2 (otp + new password)
  const [currentStep, setCurrentStep] = useState<1 | 2>(initialStep);
  const [email, setEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState(initialOtp);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState(initialOtp);
  const [resendSeconds, setResendSeconds] = useState(initialStep === 2 ? 60 : 0);

  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Initialize email when modal opens
  useEffect(() => {
    if (isOpen) {
      setEmail(initialEmail || '');
      setOtpCode(initialOtp || '');
      setNewPassword('');
      setConfirmPassword('');
      setErrorMessage(null);
      setCurrentStep(initialStep || 1);
      setResendSeconds(initialStep === 2 ? 60 : 0);
      setGeneratedOtp(initialOtp || '');
    }
  }, [isOpen, initialEmail, initialStep, initialOtp]);

  // 60-second countdown timer for resending OTP
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (currentStep === 2 && resendSeconds > 0) {
      timer = setInterval(() => {
        setResendSeconds((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [currentStep, resendSeconds]);

  if (!isOpen) return null;

  // Mask email for display in step 2 (e.g. na***@gmail.com)
  const getMaskedEmail = (raw: string) => {
    if (!raw.includes('@')) return raw;
    const [name, domain] = raw.split('@');
    if (name.length <= 2) return `${name}***@${domain}`;
    return `${name.slice(0, 3)}***@${domain}`;
  };

  // STEP 1 Action: Send Real OTP Code
  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMessage('Please enter your email address');
      return;
    }

    try {
      // 1. Check if user exists in users table
      const { data: existingUser, error: checkErr } = await supabase
        .from('users')
        .select('id, email')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (checkErr) {
        console.warn('Supabase check email note:', checkErr);
      }

      if (!existingUser) {
        setErrorMessage('Email not found in our records');
        return;
      }

      // 2. Call sendRealOTP(cleanEmail) directly via EmailJS (service_6voiadd, template_l5ce2xw)
      const otpStr = await sendRealOTP(cleanEmail);
      setGeneratedOtp(otpStr);
      setCurrentStep(2);
      setResendSeconds(60);
      onShowSnackBar(`✅ Real OTP sent to ${cleanEmail}! Check inbox & spam`);
    } catch (err: any) {
      console.error(err);
      setErrorMessage("Failed to send: " + (err?.text || err?.message || "Email error"));
    }
  };

  // Resend OTP Action
  const handleResendOtp = async () => {
    if (resendSeconds > 0) return;
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    try {
      const otpStr = await sendRealOTP(cleanEmail);
      setGeneratedOtp(otpStr);
      setResendSeconds(60);
      onShowSnackBar(`✅ Real OTP resent to ${cleanEmail}! Check inbox & spam`);
    } catch (err: any) {
      console.error(err);
      setErrorMessage("Failed to resend: " + (err?.text || err?.message || "Email error"));
    }
  };

  // STEP 2 Action: Verify OTP & Reset Password
  const handleVerifyAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otpCode.trim();

    if (!cleanOtp || cleanOtp.length !== 6) {
      setErrorMessage('Please enter the 6-digit OTP code');
      return;
    }

    if (newPassword.length < 6) {
      setErrorMessage('New password must be at least 6 characters');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('Confirm password does not match');
      return;
    }

    const res = await verifyOtpAndResetPassword(cleanEmail, cleanOtp, newPassword);

    if (res.success) {
      onShowSnackBar('Password reset successful! Please sign in');
      onSuccess(cleanEmail, newPassword);
      onClose();
    } else {
      setErrorMessage(res.error || 'Invalid or expired OTP');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-sm bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl border border-slate-100 flex flex-col animate-in fade-in slide-in-from-bottom-6 sm:zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-100 flex items-center justify-center text-[#4F2EBF] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                {currentStep === 1 ? 'Reset Password' : 'Verify OTP'}
              </h2>
              <p className="text-[11px] text-slate-500 font-medium">
                {currentStep === 1
                  ? 'Enter your email to receive OTP'
                  : `Enter 6-digit code sent to ${getMaskedEmail(email)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator Progress Bar */}
        <div className="flex items-center gap-1.5 mb-4">
          <div className="h-1 flex-1 rounded-full bg-[#4F2EBF]" />
          <div
            className={`h-1 flex-1 rounded-full transition-all duration-300 ${
              currentStep === 2 ? 'bg-[#4F2EBF]' : 'bg-slate-200'
            }`}
          />
        </div>

        {/* Error message */}
        {errorMessage && (
          <div className="mb-3.5 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* ============================================================== */}
        {/* STEP 1 DESIGN: currentStep == 1 (ONE FIELD ONLY: Email Address) */}
        {/* ============================================================== */}
        {currentStep === 1 && (
          <form onSubmit={handleSendOtp} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Email Address
              </label>
              <div className="relative flex items-center">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5" />
                <input
                  type="email"
                  placeholder="Enter your email address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isAuthLoading}
              className="w-full py-3.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
            >
              {isAuthLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>CHECKING EMAIL...</span>
                </>
              ) : (
                <span>SEND OTP CODE</span>
              )}
            </button>
          </form>
        )}

        {/* ====================================================================== */}
        {/* STEP 2 DESIGN: currentStep == 2 (OTP + New Password + Confirm Password) */}
        {/* ====================================================================== */}
        {currentStep === 2 && (
          <form onSubmit={handleVerifyAndReset} className="space-y-3">
            {/* FIELD 1: OTP Code (6 digits, number input) */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-slate-700">
                  OTP Code - 6 digits
                </label>
                <span className="text-[10px] text-slate-400">Valid 15 mins</span>
              </div>
              <div className="relative flex items-center">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  placeholder="------"
                  value={otpCode}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9]/g, '');
                    setOtpCode(val);
                  }}
                  required
                  autoFocus
                  className="w-full text-center py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base font-mono font-black tracking-[0.3em] text-[#4F2EBF] focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
                />
              </div>
            </div>

            {/* FIELD 2: New Password (obscure) */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                New Password <span className="text-slate-400 font-normal">(min 6 chars)</span>
              </label>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5" />
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  className="w-full pl-10 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-3 text-slate-400 hover:text-slate-600 transition"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* FIELD 3: Confirm New Password */}
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Confirm New Password
              </label>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full pl-10 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#4F2EBF] focus:bg-white transition"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 text-slate-400 hover:text-slate-600 transition"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* BUTTON: Verify OTP & Reset Password */}
            <button
              type="submit"
              disabled={isAuthLoading}
              className="w-full py-3.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
            >
              {isAuthLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>VERIFYING & RESETTING...</span>
                </>
              ) : (
                <span>VERIFY OTP & RESET PASSWORD</span>
              )}
            </button>

            {/* Below button: Resend OTP and Change Email */}
            <div className="pt-2 flex flex-col items-center gap-1.5 text-center">
              {resendSeconds > 0 ? (
                <span className="text-[11px] font-medium text-slate-500">
                  Resend OTP in <strong className="text-[#4F2EBF] font-mono">{resendSeconds}s</strong>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={isAuthLoading}
                  className="text-xs font-bold text-[#4F2EBF] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Resend OTP</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setCurrentStep(1);
                  setErrorMessage(null);
                }}
                className="text-[11px] text-[#6B7280] hover:text-[#4F2EBF] underline transition font-medium flex items-center gap-1 cursor-pointer mt-1"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Change Email</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
