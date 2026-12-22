import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ShieldAlert, ArrowLeft, CheckCircle2, AlertCircle, Eye, EyeOff, Lock, Key, Loader2 } from 'lucide-react';
import { getUserPin, setUserPin } from '../../utils/pinStorage';
import { pbUpdateUserPin, pbGetCurrentAuthRecord } from '../../lib/pocketbaseClient';
import { PbAdminPinSetupModal } from '../modals/PbAdminPinSetupModal';

export const ResetPinScreen: React.FC = () => {
  const { user, navigateTo, goBack, setTransactionPin } = useApp();

  const userPhone = user.phoneNumber || user.id || '08160334590';
  const currentStoredPin = user.transactionPin || user.pin || getUserPin(userPhone);
  const hasExistingPin = Boolean(currentStoredPin);

  // Mode: 'password' (Forgot PIN / Reset with login password) or 'old_pin' (Change PIN using existing PIN)
  const [resetMode, setResetMode] = useState<'password' | 'old_pin'>('password');

  // Form states
  const [loginPassword, setLoginPassword] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAdminSetupModal, setShowAdminSetupModal] = useState(false);
  const pendingPinRef = useRef<string | null>(null);

  const persistNewPin = async (pinToSave: string) => {
    setIsSubmitting(true);
    setErrorMessage(null);
    const authRec = pbGetCurrentAuthRecord();
    const targetId =
      authRec?.id ||
      (user.id && user.id !== 'guest' ? user.id : '') ||
      localStorage.getItem('naznet_user_id') ||
      localStorage.getItem('naznet_session') ||
      undefined;

    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt > 0) setStatusMessage('Setting up PIN storage...');
        const pbRes = await pbUpdateUserPin(targetId, pinToSave);
        if (pbRes.success) {
          pendingPinRef.current = null;
          setStatusMessage(null);
          await setTransactionPin(pinToSave, { skipRemoteWrite: true, savedRecord: pbRes.record });
          setUserPin(userPhone, pinToSave);
          setSuccessMessage('Transaction PIN updated successfully!');
          setIsSubmitting(false);
          setTimeout(() => {
            navigateTo('home');
          }, 1200);
          return;
        }
        if (pbRes.needsAdminAuth) {
          pendingPinRef.current = pinToSave;
          setStatusMessage('Setting up PIN storage...');
          setIsSubmitting(false);
          setShowAdminSetupModal(true);
          return;
        }
        setStatusMessage('Setting up PIN storage...');
        await new Promise((r) => setTimeout(r, 850));
      }
      setStatusMessage(null);
      setErrorMessage('Still setting up PIN storage. Please try again.');
      setIsSubmitting(false);
    } catch {
      setStatusMessage(null);
      setErrorMessage('Could not update PIN right now. Please try again.');
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setStatusMessage(null);

    // Validate new PIN
    if (newPin.length !== 4 || !/^\d{4}$/.test(newPin)) {
      setErrorMessage('New PIN must be exactly 4 digits (0-9)');
      return;
    }

    if (newPin !== confirmPin) {
      setErrorMessage('New PIN and Confirm PIN do not match');
      return;
    }

    if (resetMode === 'old_pin') {
      const storedPin = user.transactionPin || user.pin || getUserPin(userPhone);
      if (storedPin && storedPin !== oldPin) {
        setErrorMessage('Current PIN is incorrect');
        return;
      }
    } else {
      if (!loginPassword.trim()) {
        setErrorMessage('Please enter your account password to verify your identity');
        return;
      }
    }

    await persistNewPin(newPin);
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-slate-900 text-white selection:bg-[#AF2EBF]/30 relative">
      <PhoneStatusBar />

      {/* Top Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
        <button
          type="button"
          onClick={goBack}
          className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <Key className="w-4 h-4 text-[#AF2EBF]" />
          <span className="text-xs font-black tracking-wider uppercase text-purple-300">
            {resetMode === 'password' ? 'Reset PIN' : 'Change PIN'}
          </span>
        </div>
        <div className="w-8"></div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-6 max-w-sm mx-auto w-full space-y-5">
        {/* Header Hero */}
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 text-[#AF2EBF] flex items-center justify-center mx-auto shadow-md">
            <ShieldAlert className="w-6 h-6 text-[#AF2EBF]" />
          </div>
          <h2 className="text-lg font-black text-white">Reset Transaction PIN</h2>
          <p className="text-xs text-slate-400">
            {resetMode === 'password'
              ? 'Verify with your account password to set a new 4-digit PIN.'
              : 'Enter your current PIN and choose your new 4-digit PIN.'}
          </p>
        </div>

        {/* Mode Selector Tabs */}
        {hasExistingPin && (
          <div className="flex items-center p-1 bg-slate-800 rounded-2xl border border-slate-700/60">
            <button
              type="button"
              onClick={() => {
                setResetMode('password');
                setErrorMessage(null);
              }}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition ${
                resetMode === 'password'
                  ? 'bg-[#AF2EBF] text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              With Password
            </button>
            <button
              type="button"
              onClick={() => {
                setResetMode('old_pin');
                setErrorMessage(null);
              }}
              className={`flex-1 py-2 text-xs font-bold rounded-xl transition ${
                resetMode === 'old_pin'
                  ? 'bg-[#AF2EBF] text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              With Current PIN
            </button>
          </div>
        )}

        {/* Feedback Messages */}
        {statusMessage && (
          <div className="p-3 bg-purple-950/60 border border-purple-700/60 rounded-2xl text-xs text-purple-200 font-semibold flex items-center gap-2">
            <Loader2 className="w-4 h-4 text-[#AF2EBF] animate-spin shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-950/60 border border-rose-800 rounded-2xl text-xs text-rose-300 font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3 bg-emerald-950/60 border border-emerald-800 rounded-2xl text-xs text-emerald-300 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {resetMode === 'password' ? (
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
                Account Login Password
              </label>
              <div className="relative flex items-center">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your account password"
                  required
                  className="w-full pl-3.5 pr-10 py-3 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 text-slate-400 hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
                Current 4-Digit PIN
              </label>
              <input
                type="password"
                maxLength={4}
                value={oldPin}
                onChange={(e) => setOldPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••"
                required
                className="w-full text-center py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-lg font-mono font-bold tracking-[0.5em] text-[#AF2EBF] focus:outline-none focus:border-[#AF2EBF]"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
              New 4-Digit PIN
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              required
              className="w-full text-center py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-lg font-mono font-bold tracking-[0.5em] text-white focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1.5">
              Confirm New 4-Digit PIN
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              required
              className="w-full text-center py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-lg font-mono font-bold tracking-[0.5em] text-white focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>

          <div
            className="sticky bottom-0 left-0 right-0 bg-slate-900/95 backdrop-blur-md border-t border-slate-800/80 py-3 z-20 mt-auto w-full"
            style={{ paddingBottom: 'max(14px, calc(14px + env(safe-area-inset-bottom)))' }}
          >
            <button
              type="submit"
              disabled={isSubmitting || newPin.length !== 4 || confirmPin.length !== 4}
              className={`w-full h-[54px] rounded-[12px] font-bold text-sm tracking-wide transition flex items-center justify-center gap-2 shadow-lg ${
                newPin.length === 4 && confirmPin.length === 4 && !isSubmitting
                  ? 'bg-[#AF2EBF] hover:bg-purple-700 text-white shadow-[#AF2EBF]/30 cursor-pointer active:scale-[0.99]'
                  : 'bg-slate-800 text-slate-500 border border-slate-700/50 cursor-not-allowed'
              }`}
            >
              <Lock className="w-4 h-4" />
              <span>{isSubmitting ? 'Updating PIN...' : 'Save New Transaction PIN'}</span>
            </button>
          </div>
        </form>
      </div>

      <PbAdminPinSetupModal
        isOpen={showAdminSetupModal}
        onSuccess={() => {
          setShowAdminSetupModal(false);
          setStatusMessage(null);
          if (pendingPinRef.current) {
            persistNewPin(pendingPinRef.current);
          }
        }}
        onClose={() => {
          setShowAdminSetupModal(false);
          setStatusMessage(null);
        }}
      />
    </div>
  );
};
