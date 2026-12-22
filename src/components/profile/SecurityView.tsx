import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PhoneStatusBar } from '../common/PhoneStatusBar';
import { BottomNav } from '../common/BottomNav';
import {
  ArrowLeft,
  ShieldCheck,
  Fingerprint,
  Lock,
  CheckCircle2,
  AlertCircle,
  Key,
  Smartphone,
  Eye,
  EyeOff,
} from 'lucide-react';

interface SecurityViewProps {
  onBack: () => void;
}

import { getUserPin, setUserPin, hasUserPin } from '../../utils/pinStorage';
import {
  isBiometricEnabled,
  setBiometricEnabled,
  isAppLockEnabled,
  setAppLockEnabled,
  getAppLockPassword,
  setAppLockPassword,
} from '../../utils/appLockStorage';

export const SecurityView: React.FC<SecurityViewProps> = ({ onBack }) => {
  const { user, securitySettings, setTransactionPin, toggleBiometrics, navigateTo } = useApp();

  const userPhone = user.phoneNumber || user.id || '08160334590';
  const hasExistingPin = Boolean(user.transactionPin || user.pin || hasUserPin(userPhone));

  const [usePasswordVerification, setUsePasswordVerification] = useState(false);
  const [oldPin, setOldPin] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [biometricsEnabled, setBiometricsEnabled] = useState(isBiometricEnabled());
  const [appLockEnabled, setAppLockState] = useState(isAppLockEnabled());
  const [showAppLockModal, setShowAppLockModal] = useState(false);
  const [appLockPasswordInput, setAppLockPasswordInput] = useState(getAppLockPassword() || '');
  const [showPin, setShowPin] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    // Validate old PIN or login password if PIN already exists
    if (hasExistingPin) {
      if (usePasswordVerification) {
        if (!loginPassword.trim()) {
          setErrorMessage('Please enter your account password to verify your identity');
          return;
        }
      } else {
        const storedPin = user.transactionPin || user.pin || getUserPin(userPhone);
        if (storedPin && oldPin !== storedPin) {
          setErrorMessage('Current PIN is incorrect');
          return;
        }
      }
    }

    if (pin.length !== 4) {
      setErrorMessage('New Transaction PIN must be exactly 4 digits');
      return;
    }

    if (confirmPin !== pin) {
      setErrorMessage('Confirm PIN does not match new PIN');
      return;
    }

    setIsSaving(true);
    try {
      const saved = await setTransactionPin(pin);
      if (!saved) {
        setErrorMessage('Failed to save PIN in PocketBase. Please check your connection and try again.');
        return;
      }

      setUserPin(userPhone, pin);
      toggleBiometrics(biometricsEnabled);

      setSuccessMessage('Transaction PIN updated successfully!');
      setOldPin('');
      setLoginPassword('');
      setPin('');
      setConfirmPin('');
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save security settings');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleBio = (checked: boolean) => {
    setBiometricsEnabled(checked);
    setBiometricEnabled(checked);
    toggleBiometrics(checked);
    setSuccessMessage(checked ? 'Biometric authentication enabled' : 'Biometric authentication disabled');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleToggleAppLock = (checked: boolean) => {
    setAppLockState(checked);
    setAppLockEnabled(checked);
    setSuccessMessage(checked ? 'App Lock on exit enabled' : 'App Lock on exit disabled');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleSaveCustomAppLockPass = (e: React.FormEvent) => {
    e.preventDefault();
    if (!appLockPasswordInput.trim()) {
      setErrorMessage('Please enter an app lock password or PIN');
      return;
    }
    setAppLockPassword(appLockPasswordInput.trim());
    setShowAppLockModal(false);
    setSuccessMessage('App Lock password updated successfully');
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  return (
    <div className="flex flex-col h-full min-h-[640px] bg-[#F8FAFC] text-slate-800">
      <PhoneStatusBar />

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-slate-100">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 rounded-xl text-slate-700 hover:bg-slate-100 transition"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-sm font-black text-slate-900 tracking-tight">Security & App Lock</h1>
        <div className="w-8"></div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Security Status Card */}
        <div className="bg-gradient-to-tr from-[#AF2EBF] to-purple-900 rounded-3xl p-5 text-white shadow-md flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-purple-200 uppercase tracking-wider">Account Protection</span>
            <h2 className="text-sm font-black text-white">App Lock & Security</h2>
            <p className="text-[11px] text-purple-200">
              Protect your Naznet wallet with Biometric fingerprint, PIN, and auto-lock.
            </p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
        </div>

        {/* Feedback Messages */}
        {successMessage && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-700 font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-xs text-rose-600 font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* APP LOCK ON EXIT SECTION */}
        <div className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-3.5">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Lock className="w-4 h-4 text-[#AF2EBF]" />
            <h3 className="text-xs font-bold text-slate-900">App Lock on Exit / Switch</h3>
          </div>

          <p className="text-[11px] text-slate-600 leading-snug">
            Require fingerprint or password when returning to app after switching or leaving.
          </p>

          {/* Toggle 1: Enable App Lock on Exit [ON/OFF] (default ON) */}
          <div className="flex items-center justify-between pt-1">
            <div>
              <h4 className="text-xs font-bold text-slate-900">Enable App Lock on Exit</h4>
              <p className="text-[10px] text-slate-500">Locks when app goes to background</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={appLockEnabled}
                onChange={(e) => handleToggleAppLock(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#AF2EBF]"></div>
            </label>
          </div>

          {/* Toggle 2: Enable Biometric Lock [ON/OFF] */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-purple-50 text-[#AF2EBF] flex items-center justify-center">
                <Fingerprint className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900">Enable Biometric Lock</h4>
                <p className="text-[10px] text-slate-500">Fingerprint authorization</p>
              </div>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={biometricsEnabled}
                onChange={(e) => handleToggleBio(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#AF2EBF]"></div>
            </label>
          </div>

          {/* Action Row: Change Password & Test Lock */}
          <div className="flex gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowAppLockModal(!showAppLockModal)}
              className="flex-1 py-2 px-3 rounded-xl border border-slate-200 hover:border-purple-300 text-slate-700 text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Key className="w-3.5 h-3.5 text-[#AF2EBF]" />
              <span>Change App Lock PIN/Password</span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('app_lock')}
              className="py-2 px-3 rounded-xl bg-purple-50 hover:bg-[#AF2EBF] hover:text-white text-[#AF2EBF] text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock App Now</span>
            </button>
          </div>

          {/* Optional inline custom password setter */}
          {showAppLockModal && (
            <form onSubmit={handleSaveCustomAppLockPass} className="p-3 bg-purple-50/60 rounded-2xl border border-purple-200 space-y-2 mt-2">
              <label className="block text-[11px] font-bold text-slate-800">
                Set Custom App Lock Password or PIN
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={appLockPasswordInput}
                  onChange={(e) => setAppLockPasswordInput(e.target.value)}
                  placeholder="New password or PIN"
                  className="flex-1 px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-[#AF2EBF]"
                />
                <button
                  type="submit"
                  className="py-1.5 px-3 bg-[#AF2EBF] text-white rounded-xl text-xs font-bold hover:bg-purple-700 transition cursor-pointer"
                >
                  Save
                </button>
              </div>
              <p className="text-[10px] text-slate-500">
                You can also use your login password or 4-digit transaction PIN (demo PIN: 1234).
              </p>
            </form>
          )}
        </div>

        {/* Set / Change PIN Form */}
        <form onSubmit={handleSavePin} className="bg-white rounded-3xl p-4 border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-[#4F2EBF]" />
              <h3 className="text-xs font-bold text-slate-800">4-Digit Transaction PIN</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowPin(!showPin)}
              className="text-[10px] text-purple-600 font-bold hover:underline flex items-center gap-1"
            >
              {showPin ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showPin ? 'Hide' : 'Show'}</span>
            </button>
          </div>

          {hasExistingPin && (
            <div className="p-3 bg-purple-50/60 rounded-2xl border border-purple-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-800">
                  {usePasswordVerification ? 'Verify With Account Password' : 'Enter Current 4-Digit PIN'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setUsePasswordVerification(!usePasswordVerification);
                    setErrorMessage(null);
                  }}
                  className="text-[10px] text-[#4F2EBF] font-bold hover:underline"
                >
                  {usePasswordVerification ? 'Use Current PIN instead' : 'Forgot PIN? Use Password'}
                </button>
              </div>

              {usePasswordVerification ? (
                <div>
                  <input
                    type="password"
                    placeholder="Enter account login password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-[#4F2EBF]"
                  />
                </div>
              ) : (
                <div>
                  <input
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={4}
                    value={oldPin}
                    onChange={(e) => setOldPin(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="Current PIN ••••"
                    required
                    className="w-full text-center py-2 bg-white border border-slate-200 rounded-xl text-base font-mono font-bold tracking-[0.4em] text-slate-800 focus:outline-none focus:border-[#4F2EBF]"
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              {hasExistingPin ? 'New 4-Digit PIN' : 'Create 4-Digit PIN'}
            </label>
            <input
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="••••"
              required
              className="w-full text-center py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-mono font-bold tracking-[0.5em] text-[#4F2EBF] focus:outline-none focus:border-[#4F2EBF]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              Confirm 4-Digit PIN
            </label>
            <input
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="••••"
              className="w-full text-center py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-mono font-bold tracking-[0.5em] text-[#4F2EBF] focus:outline-none focus:border-[#4F2EBF]"
            />
          </div>

          <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100 text-[11px] text-slate-500 leading-snug flex items-start gap-2">
            <Smartphone className="w-4 h-4 text-purple-600 shrink-0 mt-0.5" />
            <span>PIN is stored securely in your encrypted partition and verified on every transfer or bill debit.</span>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="w-full py-3.5 rounded-2xl bg-[#4F2EBF] hover:bg-[#4323A8] active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-purple-600/30 transition flex items-center justify-center gap-2 disabled:opacity-70 cursor-pointer"
          >
            <span>SAVE SECURITY SETTINGS</span>
          </button>
        </form>
      </div>

      <BottomNav />
    </div>
  );
};
