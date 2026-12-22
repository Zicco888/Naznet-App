import React, { useState } from 'react';
import { ShieldCheck, Lock, Eye, EyeOff, Loader2, CheckCircle2, AlertCircle, X } from 'lucide-react';
import {
  pbAuthenticateSuperuser,
  pbEnsureUsersSchemaFields,
  pbEnsureTransactionsCollection,
} from '../../lib/pocketbaseClient';

interface PbAdminPinSetupModalProps {
  isOpen: boolean;
  onSuccess: () => void;
  onClose?: () => void;
  title?: string;
  description?: string;
  statusLabel?: string;
}

export const PbAdminPinSetupModal: React.FC<PbAdminPinSetupModalProps> = ({
  isOpen,
  onSuccess,
  onClose,
  title = 'Allow PocketBase Admin to setup PIN',
  description,
  statusLabel = 'Setting up PIN storage...',
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDone, setIsDone] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isWorking) return;

    setErrorMessage(null);
    setStatusMessage(statusLabel);
    setIsWorking(true);

    try {
      const authRes = await pbAuthenticateSuperuser(email, password);
      if (!authRes.success || !authRes.token) {
        setIsWorking(false);
        setStatusMessage(null);
        setErrorMessage(authRes.error || 'Invalid PocketBase Admin email or password.');
        return;
      }

      // Automatically ensure `users` fields (`transaction_pin`, `account_number`) AND `transactions` collection
      let ready = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        setStatusMessage(statusLabel);
        const [usersRes, txRes] = await Promise.all([
          pbEnsureUsersSchemaFields({
            superuserToken: authRes.token,
            forceCheck: true,
          }),
          pbEnsureTransactionsCollection({
            superuserToken: authRes.token,
            forceCheck: true,
          }),
        ]);
        if (usersRes.ready && txRes.ready) {
          ready = true;
          break;
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }

      if (!ready) {
        setIsWorking(false);
        setStatusMessage(`${statusLabel} Please tap Allow again.`);
        return;
      }

      setIsDone(true);
      setStatusMessage('Setup complete!');
      setIsWorking(false);

      setTimeout(() => {
        onSuccess();
      }, 450);
    } catch {
      setIsWorking(false);
      setStatusMessage(null);
      setErrorMessage('Could not connect right now. Please try again.');
    }
  };

  return (
    <div className="absolute inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-sm bg-slate-900 border border-purple-500/40 rounded-3xl shadow-2xl p-5 text-white space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-[#AF2EBF]/20 border border-[#AF2EBF]/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#AF2EBF]" />
            </div>
            <div>
              <h2 className="text-sm font-black text-white leading-tight">{title}</h2>
              <p className="text-[11px] text-purple-300 mt-0.5">One-time automatic setup</p>
            </div>
          </div>
          {onClose && !isWorking && !isDone && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          {description || (
            <>
              Sign in once with your PocketBase Admin account to automatically create{' '}
              <span className="font-mono text-purple-300">transaction_pin</span>,{' '}
              <span className="font-mono text-purple-300">account_number</span>, and{' '}
              <span className="font-mono text-purple-300">transactions</span> storage. You will never be asked again.
            </>
          )}
        </p>

        {statusMessage && (
          <div className="p-3 rounded-2xl bg-purple-950/60 border border-purple-700/50 flex items-center gap-2 text-xs font-semibold text-purple-200">
            {isDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Loader2 className="w-4 h-4 text-[#AF2EBF] animate-spin shrink-0" />
            )}
            <span>{statusMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="p-3 rounded-2xl bg-rose-950/60 border border-rose-800/70 flex items-center gap-2 text-xs font-semibold text-rose-300">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">
              PocketBase Admin Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@yourdomain.com"
              autoComplete="username"
              required
              disabled={isWorking || isDone}
              className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">
              PocketBase Admin Password
            </label>
            <div className="relative flex items-center">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter PocketBase Admin password"
                autoComplete="current-password"
                required
                disabled={isWorking || isDone}
                className="w-full pl-3.5 pr-10 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 text-slate-400 hover:text-slate-200 cursor-pointer"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isWorking || isDone || !email.trim() || !password.trim()}
            className="w-full h-11 rounded-xl bg-[#AF2EBF] hover:bg-purple-700 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-black tracking-wide transition flex items-center justify-center gap-2 shadow-lg shadow-[#AF2EBF]/25 cursor-pointer disabled:cursor-not-allowed"
          >
            {isWorking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Setting up PIN storage...</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>Allow &amp; Setup PIN Storage</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
