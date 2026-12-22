import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { ShieldCheck, Delete, ArrowLeft, CheckCircle2, AlertCircle, Lock, Loader2 } from 'lucide-react';
import {
  pbUpdateUserPin,
  pbGetCurrentAuthRecord,
  pbEnsureUsersSchemaFields,
} from '../../lib/pocketbaseClient';
import { PbAdminPinSetupModal } from '../modals/PbAdminPinSetupModal';
import { consumePostLoginRedirect } from '../../utils/platform';

export const SetTransactionPinScreen: React.FC = () => {
  const { user, navigateTo, goBack, setTransactionPin } = useApp();

  const [pin, setPin] = useState<string>('');
  const [confirmMode, setConfirmMode] = useState<boolean>(false);
  const [firstPin, setFirstPin] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [setupStatusMessage, setSetupStatusMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState<boolean>(false);
  const [shake, setShake] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showAdminSetupModal, setShowAdminSetupModal] = useState<boolean>(false);

  const pendingPinToSaveRef = useRef<string | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // User identifier from pending registration or authenticated user
  const pendingUser = (() => {
    try {
      return JSON.parse(sessionStorage.getItem('naznet_pending_pin_user') || '{}');
    } catch {
      return {};
    }
  })();

  const resolveTargetUserId = useCallback(() => {
    const authRec = pbGetCurrentAuthRecord();
    return (
      authRec?.id ||
      (user.id && user.id !== 'guest' ? user.id : pendingUser.id) ||
      localStorage.getItem('naznet_user_id') ||
      localStorage.getItem('naznet_session') ||
      undefined
    );
  }, [user.id, pendingUser.id]);

  // Automatically ensure `transaction_pin` & `account_number` fields exist on PocketBase `users` on screen open
  useEffect(() => {
    let cancelled = false;

    const ensurePinStorageReady = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (cancelled) return;
        const res = await pbEnsureUsersSchemaFields();
        if (cancelled) return;

        if (res.ready) {
          setSetupStatusMessage(null);
          return;
        }

        if (res.needsAdminAuth) {
          setSetupStatusMessage(null);
          setShowAdminSetupModal(true);
          return;
        }

        // Transient failure -> show friendly status and retry automatically
        setSetupStatusMessage('Setting up PIN storage...');
        await new Promise((r) => setTimeout(r, 900));
      }
      if (!cancelled) {
        setSetupStatusMessage(null);
      }
    };

    ensurePinStorageReady();
    return () => {
      cancelled = true;
    };
  }, []);

  // Handle number click on keypad
  const handleNumberClick = (digit: string) => {
    if (showAdminSetupModal || isSaving || isSuccess) return;
    if (pin.length < 4) {
      setErrorMessage(null);
      setPin((prev) => prev + digit);
    }
  };

  // Handle delete
  const handleDelete = () => {
    if (showAdminSetupModal || isSaving || isSuccess) return;
    setErrorMessage(null);
    setPin((prev) => prev.slice(0, -1));
  };

  // Handle clear all
  const handleClear = () => {
    if (showAdminSetupModal || isSaving || isSuccess) return;
    setErrorMessage(null);
    setPin('');
  };

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  // Save confirmed 4-digit PIN with automatic schema setup & silent retries (never shows raw schema errors)
  const saveConfirmedPin = useCallback(
    async (pinToSave: string) => {
      setErrorMessage(null);
      setIsSaving(true);
      const targetId = resolveTargetUserId();

      for (let attempt = 0; attempt < 3; attempt++) {
        if (!mountedRef.current) return;
        if (attempt > 0) {
          setSetupStatusMessage('Setting up PIN storage...');
        }

        const result = await pbUpdateUserPin(targetId, pinToSave);
        if (!mountedRef.current) return;

        if (result.success) {
          pendingPinToSaveRef.current = null;
          setSetupStatusMessage(null);
          await setTransactionPin(pinToSave, {
            skipRemoteWrite: true,
            savedRecord: result.record,
          });
          setIsSuccess(true);
          setIsSaving(false);

          setTimeout(() => {
            sessionStorage.removeItem('naznet_pending_pin_user');
            const returnScreen = consumePostLoginRedirect();
            navigateTo(returnScreen || 'home');
          }, 900);
          return;
        }

        if (result.needsAdminAuth) {
          // Prompt ONE-TIME PocketBase Admin authorization, then immediately resume saving this PIN
          pendingPinToSaveRef.current = pinToSave;
          setIsSaving(false);
          setSetupStatusMessage('Setting up PIN storage...');
          setShowAdminSetupModal(true);
          return;
        }

        // Transient or field-creation retry -> show friendly message and retry automatically
        setSetupStatusMessage('Setting up PIN storage...');
        await new Promise((r) => setTimeout(r, 900));
      }

      if (!mountedRef.current) return;
      setIsSaving(false);
      setSetupStatusMessage(null);
      triggerShake();
      setErrorMessage('Still setting up PIN storage. Please tap Confirm & Activate PIN again.');
    },
    [navigateTo, resolveTargetUserId, setTransactionPin]
  );

  // Logic: First entry -> confirmMode; Second entry -> compare and PATCH to PocketBase users
  const handleContinue = async () => {
    if (pin.length !== 4 || isSaving || isSuccess || showAdminSetupModal) return;

    if (!confirmMode) {
      setFirstPin(pin);
      setPin('');
      setConfirmMode(true);
      setErrorMessage(null);
    } else {
      if (pin === firstPin) {
        await saveConfirmedPin(firstPin);
      } else {
        triggerShake();
        setErrorMessage("PINs don't match. Please try again.");
        setPin('');
      }
    }
  };

  // Handle physical keyboard input (paused while Admin Setup modal is open)
  useEffect(() => {
    if (showAdminSetupModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleNumberClick(e.key);
      } else if (e.key === 'Backspace') {
        handleDelete();
      } else if (e.key === 'Enter' && pin.length === 4) {
        handleContinue();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pin, confirmMode, firstPin, showAdminSetupModal, isSaving, isSuccess]);

  const handleAdminSetupSuccess = async () => {
    setShowAdminSetupModal(false);
    setSetupStatusMessage(null);
    if (pendingPinToSaveRef.current) {
      const queuedPin = pendingPinToSaveRef.current;
      await saveConfirmedPin(queuedPin);
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-slate-900 text-white overflow-y-auto box-border selection:bg-[#AF2EBF]/30 relative">
      <PhoneStatusBar />

      {/* Top Header - Sticky */}
      <div className="shrink-0 flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-slate-900/95 backdrop-blur-md sticky top-0 z-20">
        <button
          type="button"
          onClick={() => {
            if (confirmMode) {
              setConfirmMode(false);
              setPin('');
              setErrorMessage(null);
            } else {
              goBack();
            }
          }}
          className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-[#AF2EBF] animate-pulse"></div>
          <span className="text-xs font-black tracking-wider uppercase text-purple-300">Naznet Security</span>
        </div>
        <div className="w-8"></div>
      </div>

      {/* Inner Content Wrapper with bottom padding for sticky button */}
      <div className="flex-1 flex flex-col justify-between px-4 pt-3 pb-[80px] max-w-sm mx-auto w-full box-border">
        {/* Header Titles */}
        <div className="text-center space-y-1 mt-1 shrink-0">
          <div className="w-12 h-12 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 text-[#AF2EBF] flex items-center justify-center mx-auto mb-2 shadow-lg shadow-[#AF2EBF]/10">
            <ShieldCheck className="w-6 h-6 text-[#AF2EBF]" />
          </div>
          <h1 className="text-lg font-black text-white tracking-tight">Secure Your Account</h1>
          <p className="text-xs font-semibold text-purple-300">
            {confirmMode ? 'Confirm Your PIN' : 'Create 4-digit transaction PIN'}
          </p>
          <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-relaxed">
            {confirmMode
              ? 'Re-enter the same 4-digit PIN to confirm and activate'
              : 'This PIN will be required to approve every purchase, bill payment, and withdrawal.'}
          </p>
        </div>

        {/* 4 Digit Boxes */}
        <div className="my-3 shrink-0">
          <div
            className={`flex items-center justify-center gap-3.5 transition-transform ${
              shake ? 'animate-bounce' : ''
            }`}
          >
            {[0, 1, 2, 3].map((index) => {
              const isFilled = pin.length > index;
              return (
                <div
                  key={index}
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center text-xl font-bold transition-all duration-200 ${
                    isFilled
                      ? 'border-2 border-[#AF2EBF] bg-purple-950/40 text-white shadow-md shadow-[#AF2EBF]/20 scale-105'
                      : index === pin.length
                      ? 'border-2 border-[#AF2EBF]/60 bg-slate-800/80 animate-pulse'
                      : 'border border-slate-700 bg-slate-800/40 text-slate-500'
                  }`}
                >
                  {isFilled ? (
                    <span className="w-3.5 h-3.5 rounded-full bg-[#AF2EBF] inline-block shadow-sm"></span>
                  ) : (
                    <span className="text-slate-600 text-xs">•</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Feedback & Status */}
          <div className="min-h-[24px] mt-2 text-center">
            {setupStatusMessage && !isSuccess && (
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-purple-300 animate-in fade-in">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#AF2EBF]" />
                <span>{setupStatusMessage}</span>
              </div>
            )}
            {!setupStatusMessage && errorMessage && (
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-rose-400 animate-in fade-in">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}
            {isSuccess && (
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-emerald-400 animate-in fade-in">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>PIN created successfully! Redirecting...</span>
              </div>
            )}
          </div>
        </div>

        {/* Numeric Keypad 0-9 with delete button */}
        <div className="w-full max-w-[280px] mx-auto grid grid-cols-3 gap-2 my-2 shrink-0">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleNumberClick(digit)}
              className="h-12 rounded-2xl bg-slate-800/80 hover:bg-slate-700/80 active:bg-[#AF2EBF]/30 text-white text-lg font-bold transition flex items-center justify-center border border-slate-700/50 shadow-sm"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={handleClear}
            className="h-12 rounded-2xl bg-slate-800/40 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-bold transition flex items-center justify-center border border-slate-800"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => handleNumberClick('0')}
            className="h-12 rounded-2xl bg-slate-800/80 hover:bg-slate-700/80 active:bg-[#AF2EBF]/30 text-white text-lg font-bold transition flex items-center justify-center border border-slate-700/50 shadow-sm"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="h-12 rounded-2xl bg-slate-800/60 hover:bg-slate-700/80 active:bg-rose-900/30 text-slate-300 hover:text-rose-400 transition flex items-center justify-center border border-slate-700/50"
            title="Delete"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Button container (Continue / Confirm PIN): Always sticky at bottom */}
      <div
        className="sticky bottom-0 left-0 right-0 bg-slate-900/95 backdrop-blur-md border-t border-slate-800/80 px-4 py-3 z-30 mt-auto w-full shadow-2xl"
        style={{ paddingBottom: 'max(14px, calc(14px + env(safe-area-inset-bottom)))' }}
      >
        <div className="max-w-sm mx-auto w-full">
          <button
            type="button"
            onClick={handleContinue}
            disabled={pin.length !== 4 || isSuccess || isSaving}
            className={`w-full h-[54px] rounded-[12px] font-bold text-base transition flex items-center justify-center gap-2 shadow-lg ${
              pin.length === 4 && !isSuccess && !isSaving
                ? 'bg-[#AF2EBF] hover:bg-purple-700 text-white shadow-[#AF2EBF]/30 cursor-pointer active:scale-[0.99]'
                : 'bg-slate-800 text-slate-500 border border-slate-700/50 cursor-not-allowed'
            }`}
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>
              {isSaving
                ? setupStatusMessage || 'Saving PIN...'
                : confirmMode
                ? 'Confirm & Activate PIN'
                : 'Continue'}
            </span>
          </button>
        </div>
      </div>

      {/* ONE-TIME PocketBase Admin authorization popup (only shown if superuser isn't authorized yet & fields are missing) */}
      <PbAdminPinSetupModal
        isOpen={showAdminSetupModal}
        onSuccess={handleAdminSetupSuccess}
        onClose={() => {
          setShowAdminSetupModal(false);
          setSetupStatusMessage(null);
        }}
      />
    </div>
  );
};
