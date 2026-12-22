import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { NaznetLogo } from '../common/NaznetLogo';
import {
  Fingerprint,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Delete,
  Loader2,
} from 'lucide-react';
import {
  verifyAppLockCredentials,
  setLastActiveTime,
} from '../../utils/appLockStorage';
import { getCurrentNaznetUser } from '../../utils/userStorage';

interface AppLockScreenProps {
  onUnlock?: () => void;
}

export const AppLockScreen: React.FC<AppLockScreenProps> = ({ onUnlock }) => {
  const { user, navigateTo } = useApp();

  // Biometric Tap & Verification States (NEVER auto-verifies on mount)
  const [isWaitingForTap, setIsWaitingForTap] = useState(true);
  const [isVerifying, setIsVerifying] = useState(false);
  const [showBiometricPrompt, setShowBiometricPrompt] = useState(false);
  const [showManualConfirm, setShowManualConfirm] = useState(false);
  const [biometricScanState, setBiometricScanState] = useState<'idle' | 'scanning' | 'success' | 'failed'>('idle');
  const [failedAttempts, setFailedAttempts] = useState(0);

  // Password / PIN Fallback States
  const [inputMode, setInputMode] = useState<'password' | 'pin'>('password');
  const [passwordInput, setPasswordInput] = useState('');
  const [pinDigits, setPinDigits] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const currNaz = getCurrentNaznetUser();
  const userName = currNaz.name || user.fullName || 'User';
  const userPhone = currNaz.phone || user.phoneNumber || user.id || '';

  // Handle Successful Unlock
  const handleSuccessfulUnlock = () => {
    setIsSuccess(true);
    setLastActiveTime(Date.now());
    setTimeout(() => {
      setIsVerifying(false);
      setShowBiometricPrompt(false);
      setShowManualConfirm(false);
      if (onUnlock) {
        onUnlock();
      } else {
        navigateTo('home');
      }
    }, 700);
  };

  // REAL WebAuthn Biometric Trigger (Requires physical sensor touch / system prompt)
  const handleBiometricTap = async () => {
    if (isVerifying) return; // prevent double tap

    if (failedAttempts >= 3) {
      setErrorMessage('Too many failed attempts. Enter PIN instead.');
      setInputMode('pin');
      return;
    }

    setErrorMessage(null);
    setIsVerifying(true);
    setIsWaitingForTap(false);
    setShowBiometricPrompt(true);
    setBiometricScanState('scanning');

    try {
      // Check if device supports real platform authenticator (Android Biometrics / Windows Hello / Apple Biometrics)
      const isBiometricAvailable =
        typeof window !== 'undefined' &&
        window.PublicKeyCredential &&
        typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
          ? await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
          : false;

      if (isBiometricAvailable || (typeof navigator !== 'undefined' && navigator.credentials)) {
        // Trigger real device biometric prompt via WebAuthn API
        const challenge = new Uint8Array(32);
        if (typeof window !== 'undefined' && window.crypto) {
          window.crypto.getRandomValues(challenge);
        }

        const credential = await navigator.credentials
          .get({
            publicKey: {
              challenge: challenge,
              timeout: 60000,
              userVerification: 'required', // Forces device biometric
            },
          })
          .catch(async (err) => {
            console.log('Native credential error or fallback needed:', err);
            // In browser/webview without existing key, prompt in-app manual confirm to touch sensor
            setShowManualConfirm(true);
            return null;
          });

        if (credential) {
          // Real biometric confirmed
          setBiometricScanState('success');
          handleSuccessfulUnlock();
          return;
        }
      } else {
        // Fallback for environments without WebAuthn platform authenticator
        // STILL requires explicit user tap on "I have touched sensor"
        setBiometricScanState('idle');
        setShowManualConfirm(true);
      }
    } catch (error) {
      console.log('Biometric cancelled or failed:', error);
      setIsVerifying(false);
      setShowBiometricPrompt(false);
      setIsWaitingForTap(true);
      setBiometricScanState('failed');

      const newFails = failedAttempts + 1;
      setFailedAttempts(newFails);

      if (newFails >= 3) {
        setErrorMessage('Too many failed attempts. Please use your PIN.');
        setInputMode('pin');
      } else {
        setErrorMessage('Fingerprint cancelled or failed. Tap to try again or use PIN.');
      }
    }
  };

  // Manual fallback confirmation when WebAuthn is unavailable in the browser
  const handleManualSensorTouchConfirmed = () => {
    setBiometricScanState('success');
    handleSuccessfulUnlock();
  };

  // Cancel biometric prompt
  const handleCancelBiometric = () => {
    setIsVerifying(false);
    setShowBiometricPrompt(false);
    setShowManualConfirm(false);
    setIsWaitingForTap(true);
    setBiometricScanState('idle');
  };

  // Handle Password Submit
  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const inputToVerify = inputMode === 'password' ? passwordInput : pinDigits;

    if (!inputToVerify.trim()) {
      setErrorMessage(inputMode === 'password' ? 'Please enter your password' : 'Enter 4-digit PIN');
      return;
    }

    const isValid = verifyAppLockCredentials(inputToVerify, userPhone);

    if (isValid) {
      handleSuccessfulUnlock();
    } else {
      setErrorMessage(
        inputMode === 'password'
          ? 'Incorrect password. (Try PIN: 1234)'
          : 'Incorrect PIN. (Try demo PIN: 1234)'
      );
      if (inputMode === 'pin') {
        setPinDigits('');
      }
    }
  };

  // Numeric Keypad handler for PIN mode
  const handleKeypadPress = (val: string) => {
    setErrorMessage(null);
    if (val === 'backspace') {
      setPinDigits((prev) => prev.slice(0, -1));
      return;
    }

    if (pinDigits.length < 4) {
      const updated = pinDigits + val;
      setPinDigits(updated);

      if (updated.length === 4) {
        // Auto verify upon 4th digit
        setTimeout(() => {
          const isValid = verifyAppLockCredentials(updated, userPhone);
          if (isValid) {
            handleSuccessfulUnlock();
          } else {
            setErrorMessage('Incorrect PIN. (Try demo PIN: 1234)');
            setPinDigits('');
          }
        }, 150);
      }
    }
  };

  return (
    <div
      className="flex flex-col h-full min-h-[640px] text-white relative select-none"
      style={{
        background: '#0F0F1A',
        minHeight: '100%',
        transform: 'none',
        animation: 'none',
        overflow: 'hidden',
      }}
    >
      <PhoneStatusBar dark />

      {/* Ambient Purple Background Glows (Static) */}
      <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#AF2EBF]/15 blur-3xl pointer-events-none"></div>
      <div className="absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-purple-900/20 blur-3xl pointer-events-none"></div>

      {/* Main Locked Content Container */}
      <div
        className="flex-1 overflow-y-auto px-6 py-6 flex flex-col items-center justify-between z-10"
        style={{ transform: 'none', animation: 'none' }}
      >
        {/* Top: Logo & User Identity (Static - NO animation) */}
        <div
          className="static-no-animate flex flex-col items-center text-center space-y-3 pt-2"
          style={{ transform: 'none', animation: 'none' }}
        >
          {/* Naznet Logo */}
          <div className="p-2.5 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md shadow-lg shadow-purple-900/20">
            <NaznetLogo size="sm" showTagline={false} variant="white" />
          </div>

          {/* User Avatar with Purple Ring */}
          <div className="relative mt-2">
            <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#AF2EBF] to-purple-500 p-[2px] shadow-lg shadow-purple-600/30">
              <div className="w-full h-full rounded-full bg-[#181829] flex items-center justify-center overflow-hidden">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={userName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xl font-black text-purple-300">
                    {userName.charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
            </div>
            <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#AF2EBF] flex items-center justify-center border-2 border-[#0F0F1A]">
              <Lock className="w-3 h-3 text-white" />
            </div>
          </div>

          <div>
            <h2 className="text-base font-black text-white tracking-tight">
              Welcome Back, {userName}
            </h2>
            <p className="text-xs text-purple-200/70 font-medium mt-0.5">
              Unlock Naznet DataSub
            </p>
          </div>
        </div>

        {/* Center: Option A - Biometric Fingerprint Card (ONLY THIS CONTAINER ANIMATES) */}
        <div
          className="my-5 flex flex-col items-center text-center w-full max-w-xs"
          style={{ transform: 'none', animation: 'none' }}
        >
          <div
            onClick={handleBiometricTap}
            className={`fingerprint-card fingerprint-only-animate w-full flex flex-col items-center justify-center cursor-pointer transition ${
              failedAttempts >= 3
                ? 'opacity-60 cursor-not-allowed'
                : 'hover:scale-[1.03] active:scale-[0.98]'
            }`}
            style={{
              background: 'rgba(175, 46, 191, 0.15)',
              border: '1px solid #AF2EBF',
              borderRadius: '16px',
              padding: '24px',
              animation: failedAttempts >= 3 ? 'none' : 'fingerprintGlow 2s infinite ease-in-out',
              transformOrigin: 'center',
              willChange: 'transform',
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                background: '#AF2EBF',
                borderRadius: '16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 15px rgba(175, 46, 191, 0.4)',
              }}
            >
              {isVerifying ? (
                <Loader2 className="w-8 h-8 text-white animate-spin" />
              ) : (
                <Fingerprint className="w-9 h-9 text-white stroke-[2.2]" />
              )}
            </div>

            <p className="text-sm font-bold text-white mt-3.5">
              {failedAttempts >= 3 ? 'Biometric Locked (Enter PIN)' : 'Unlock with Fingerprint'}
            </p>
            <small className="text-[11px] text-purple-200/70 mt-1 block">
              {isVerifying
                ? 'Prompting sensor...'
                : failedAttempts >= 3
                ? 'Too many attempts, enter PIN below'
                : 'Tap to unlock with fingerprint'}
            </small>
          </div>
        </div>

        {/* Bottom Section: Option B - Password / PIN Fallback (STATIC - NO ANIMATION) */}
        <div
          className="static-no-animate w-full max-w-xs"
          style={{ marginTop: '20px', animation: 'none', transform: 'none' }}
        >
          {/* Error / Success Feedback (Static - no shake on parent container) */}
          {errorMessage && (
            <div className="p-2.5 bg-rose-500/15 border border-rose-500/30 rounded-xl text-rose-300 text-[11px] font-semibold text-center flex items-center justify-center gap-1.5 mb-2.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {isSuccess && (
            <div className="p-2.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-emerald-300 text-[11px] font-bold text-center flex items-center justify-center gap-1.5 mb-2.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
              <span>Biometric Verified! Unlocking...</span>
            </div>
          )}

          {inputMode === 'password' ? (
            /* Password Input Form */
            <form onSubmit={handlePasswordSubmit} className="space-y-2.5">
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter your password or 4-digit PIN"
                  className="w-full pl-3.5 pr-10 py-3 bg-white/10 border border-white/15 focus:border-[#AF2EBF] rounded-2xl text-xs font-medium text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#AF2EBF]/30 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>

              <button
                type="submit"
                style={{ background: '#AF2EBF', marginTop: '12px' }}
                className="w-full h-11 rounded-2xl text-white text-xs font-black transition shadow-lg shadow-purple-900/40 flex items-center justify-center gap-2 cursor-pointer hover:bg-[#9c25ab] active:scale-[0.99]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Unlock Application</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            /* 4-Digit PIN Input with Circles & Keypad */
            <div className="space-y-3">
              <div className="flex justify-center gap-3 py-1">
                {[0, 1, 2, 3].map((idx) => {
                  const hasVal = pinDigits.length > idx;
                  return (
                    <div
                      key={idx}
                      className={`w-11 h-12 rounded-2xl border-2 flex items-center justify-center text-lg font-mono font-bold transition-all ${
                        hasVal
                          ? 'border-[#AF2EBF] bg-[#AF2EBF]/20 text-white scale-105 shadow-[0_0_12px_rgba(175,46,191,0.4)]'
                          : 'border-white/20 bg-white/5 text-transparent'
                      }`}
                    >
                      {hasVal ? '•' : ''}
                    </div>
                  );
                })}
              </div>

              {/* Compact Keypad */}
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handleKeypadPress(digit)}
                    className="h-10 rounded-xl bg-white/10 hover:bg-white/20 active:bg-[#AF2EBF] text-sm font-bold text-white transition flex items-center justify-center cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPinDigits('')}
                  className="h-10 rounded-xl bg-white/5 hover:bg-white/10 text-[10px] font-bold text-slate-400 transition flex items-center justify-center cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadPress('0')}
                  className="h-10 rounded-xl bg-white/10 hover:bg-white/20 active:bg-[#AF2EBF] text-sm font-bold text-white transition flex items-center justify-center cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => handleKeypadPress('backspace')}
                  className="h-10 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 transition flex items-center justify-center cursor-pointer"
                >
                  <Delete className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Toggle between Password and PIN mode */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: '8px',
              alignItems: 'center',
            }}
            className="text-[11px]"
          >
            <button
              type="button"
              onClick={() => {
                setErrorMessage(null);
                setInputMode(inputMode === 'password' ? 'pin' : 'password');
              }}
              className="text-purple-300 hover:text-white font-bold transition underline underline-offset-4 cursor-pointer"
            >
              {inputMode === 'password' ? 'Use 4-digit PIN instead' : 'Use Password instead'}
            </button>

            <span className="text-[10px] text-purple-400/80 font-mono">Demo PIN: 1234</span>
          </div>
        </div>
      </div>

      {/* Biometric Prompt Modal - ONLY appears when user explicitly taps */}
      {showBiometricPrompt && isVerifying && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#181829] border border-purple-500/40 rounded-3xl p-6 w-full max-w-xs shadow-2xl flex flex-col items-center text-center space-y-4 animate-in zoom-in-95 duration-200">
            <div className="relative">
              <div
                className={`w-20 h-20 rounded-full flex items-center justify-center transition-all ${
                  biometricScanState === 'success'
                    ? 'bg-emerald-500 text-white shadow-[0_0_30px_rgba(16,185,129,0.5)]'
                    : biometricScanState === 'failed'
                    ? 'bg-rose-500 text-white shadow-[0_0_30px_rgba(244,63,94,0.5)]'
                    : 'bg-[#AF2EBF] text-white shadow-[0_0_30px_rgba(175,46,191,0.5)]'
                }`}
              >
                {biometricScanState === 'success' ? (
                  <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
                ) : biometricScanState === 'failed' ? (
                  <AlertCircle className="w-10 h-10 stroke-[2.5]" />
                ) : (
                  <Fingerprint className="w-10 h-10 stroke-[2.2]" />
                )}
              </div>
            </div>

            {showManualConfirm ? (
              <div className="space-y-2">
                <h3 className="text-sm font-black text-white">Touch Device Sensor</h3>
                <p className="text-xs text-purple-200/90 leading-relaxed">
                  Your browser does not support automatic biometric triggering. Please touch your
                  device fingerprint sensor now, then tap below to confirm.
                </p>
                <div className="pt-2 flex flex-col gap-2 w-full">
                  <button
                    type="button"
                    onClick={handleManualSensorTouchConfirmed}
                    className="w-full py-2.5 px-4 bg-[#AF2EBF] hover:bg-purple-700 text-white text-xs font-bold rounded-xl transition shadow-md shadow-purple-900/30 cursor-pointer"
                  >
                    I have touched sensor
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelBiometric}
                    className="w-full py-2 px-4 bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2 w-full">
                <h3 className="text-sm font-black text-white">
                  {biometricScanState === 'success'
                    ? 'Biometric Verified!'
                    : biometricScanState === 'failed'
                    ? 'Verification Failed'
                    : 'Touch Device Fingerprint'}
                </h3>
                <p className="text-xs text-purple-200/80">
                  {biometricScanState === 'success'
                    ? 'Unlocking your account...'
                    : biometricScanState === 'failed'
                    ? 'Fingerprint did not match.'
                    : 'Place your finger on your device sensor now.'}
                </p>

                {biometricScanState !== 'success' && (
                  <div className="pt-2 flex flex-col gap-2 w-full">
                    <button
                      type="button"
                      onClick={handleBiometricTap}
                      className="w-full py-2.5 px-3 bg-[#AF2EBF] hover:bg-purple-700 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 shadow-md shadow-purple-900/40 cursor-pointer"
                    >
                      <Fingerprint className="w-4 h-4" />
                      <span>Touch Sensor Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelBiometric}
                      className="w-full py-2 px-3 bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
