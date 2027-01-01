import React, { useState, useEffect, useRef } from 'react';
import { ShieldCheck, X, AlertCircle, Lock, Delete } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { getUserPin } from '../../utils/pinStorage';

export interface TransactionPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onVerifyPin?: (pin: string) => Promise<{ ok: boolean; error?: string }>;
  title?: string;
  details: string;
  amount: number;
  recipient?: string;
  network?: string;
}

export const TransactionPinModal: React.FC<TransactionPinModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onVerifyPin,
  title = 'Confirm Transaction',
  details,
  amount,
  recipient,
  network,
}) => {
  const { user, navigateTo } = useApp();
  const [pin, setPin] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shake, setShake] = useState<boolean>(false);
  const [isVerifying, setIsVerifying] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const userPhone = user.phoneNumber || user.id || '08160334590';

  // Reset state when opening
  useEffect(() => {
    if (isOpen) {
      setPin('');
      setErrorMessage(null);
      setShake(false);
      setIsVerifying(false);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  const handleKeypadPress = (digit: string) => {
    if (pin.length < 4) {
      setErrorMessage(null);
      const nextPin = pin + digit;
      setPin(nextPin);
      if (nextPin.length === 4) {
        verifyPinAndProceed(nextPin);
      }
    }
  };

  const handleDeleteDigit = () => {
    setErrorMessage(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const verifyPinAndProceed = async (enteredPin: string) => {
    if (isVerifying) return;
    if (enteredPin.length !== 4) {
      setErrorMessage('Please enter your 4-digit PIN');
      return;
    }

    setIsVerifying(true);
    setErrorMessage(null);

    if (onVerifyPin) {
      try {
        const result = await onVerifyPin(enteredPin);
        setIsVerifying(false);
        if (result.ok) {
          onClose();
          onSuccess();
        } else {
          triggerShake();
          setErrorMessage(result.error || 'Incorrect PIN. Please try again.');
          setPin('');
          inputRef.current?.focus();
        }
      } catch (err: any) {
        setIsVerifying(false);
        triggerShake();
        setErrorMessage(err?.message || 'Unable to verify PIN right now.');
        setPin('');
        inputRef.current?.focus();
      }
      return;
    }

    // Legacy client-side PIN check for existing callers
    const storedPin = user.transactionPin || user.pin || getUserPin(userPhone);

    setTimeout(() => {
      const effectivePin = storedPin || '1234';

      if (enteredPin === effectivePin) {
        setIsVerifying(false);
        onClose();
        onSuccess();
      } else {
        setIsVerifying(false);
        triggerShake();
        setErrorMessage('Incorrect PIN. Please try again.');
        setPin('');
        inputRef.current?.focus();
      }
    }, 300);
  };

  const handleConfirmClick = () => {
    verifyPinAndProceed(pin);
  };

  const handleForgotPin = () => {
    onClose();
    navigateTo('reset_pin');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className={`relative w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-6 text-white transition-transform ${
          shake ? 'animate-bounce' : ''
        }`}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header Icon & Title */}
        <div className="flex flex-col items-center text-center mb-4">
          <div className="w-12 h-12 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 text-[#AF2EBF] flex items-center justify-center mb-2 shadow-lg shadow-[#AF2EBF]/20">
            <ShieldCheck className="w-6 h-6 text-[#AF2EBF]" />
          </div>
          <h3 className="text-base font-black text-white">{title}</h3>
          <p className="text-[11px] text-slate-400">Authorize payment with your 4-digit PIN</p>
        </div>

        {/* Transaction Details Card */}
        <div className="bg-slate-800/80 border border-slate-700/60 rounded-2xl p-3.5 mb-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Transaction</span>
            <span className="font-bold text-white text-right truncate max-w-[180px]">{details}</span>
          </div>
          {recipient && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Recipient</span>
              <span className="font-mono text-slate-300">{recipient}</span>
            </div>
          )}
          {network && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Network</span>
              <span className="font-bold text-purple-300">{network}</span>
            </div>
          )}
          <div className="pt-2 border-t border-slate-700/50 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300">Total Amount</span>
            <span className="text-lg font-black text-emerald-400 font-mono">
              ₦{amount.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Hidden Input for Physical Keyboard / Autofocus */}
        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={4}
          value={pin}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
            setPin(digits);
            setErrorMessage(null);
            if (digits.length === 4) {
              verifyPinAndProceed(digits);
            }
          }}
          className="opacity-0 absolute -z-10 pointer-events-none"
        />

        {/* 4 Digit Boxes */}
        <div
          onClick={() => inputRef.current?.focus()}
          className="cursor-pointer mb-3"
        >
          <div className="flex items-center justify-center gap-3">
            {[0, 1, 2, 3].map((idx) => {
              const isFilled = pin.length > idx;
              return (
                <div
                  key={idx}
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg font-bold transition-all ${
                    isFilled
                      ? 'border-2 border-[#AF2EBF] bg-purple-950/40 text-white shadow-md shadow-[#AF2EBF]/20 scale-105'
                      : idx === pin.length
                      ? 'border-2 border-[#AF2EBF]/60 bg-slate-800'
                      : 'border border-slate-700 bg-slate-800/50 text-slate-500'
                  }`}
                >
                  {isFilled ? (
                    <span className="w-3.5 h-3.5 rounded-full bg-[#AF2EBF] inline-block shadow-xs"></span>
                  ) : (
                    <span className="text-slate-600 text-xs">•</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Feedback Message */}
          <div className="min-h-[22px] mt-2 text-center">
            {errorMessage ? (
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            ) : isVerifying ? (
              <span className="text-xs font-semibold text-purple-300 animate-pulse">
                Verifying PIN...
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">Tap to enter 4-digit PIN</span>
            )}
          </div>
        </div>

        {/* Compact Keypad for Easy Mobile/Mouse Entry */}
        <div className="grid grid-cols-3 gap-2 mb-4">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleKeypadPress(d)}
              className="py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 active:bg-[#AF2EBF]/30 text-white font-bold text-base border border-slate-700/40 transition shadow-xs"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={handleForgotPin}
            className="py-2.5 rounded-xl bg-slate-800/30 hover:bg-slate-800 text-[10px] text-purple-300 font-bold transition flex items-center justify-center text-center leading-tight"
          >
            Forgot?
          </button>
          <button
            type="button"
            onClick={() => handleKeypadPress('0')}
            className="py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 active:bg-[#AF2EBF]/30 text-white font-bold text-base border border-slate-700/40 transition shadow-xs"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleDeleteDigit}
            className="py-2.5 rounded-xl bg-slate-800/60 hover:bg-slate-700/80 active:bg-rose-900/30 text-slate-300 hover:text-rose-400 transition flex items-center justify-center border border-slate-700/40"
            title="Delete"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Action Buttons */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmClick}
            disabled={pin.length !== 4 || isVerifying}
            className={`flex-1 py-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-lg ${
              pin.length === 4 && !isVerifying
                ? 'bg-[#AF2EBF] hover:bg-purple-700 text-white shadow-[#AF2EBF]/30 cursor-pointer'
                : 'bg-slate-800 text-slate-500 border border-slate-700/50 cursor-not-allowed'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Confirm</span>
          </button>
        </div>

        {/* Forgot PIN Link */}
        <div className="text-center mt-3">
          <button
            type="button"
            onClick={handleForgotPin}
            className="text-[11px] text-purple-400 hover:text-purple-300 hover:underline font-semibold"
          >
            Forgot Transaction PIN? Reset here
          </button>
        </div>
      </div>
    </div>
  );
};
