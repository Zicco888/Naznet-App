import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { NaznetLogo } from '../common/NaznetLogo';
import {
  ShieldCheck,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  Smartphone,
  Clock,
  Ban,
} from 'lucide-react';
import {
  getActiveStaffSession,
  getStaffRoleDefinition,
  getStaffRoleFromPath,
  getStaffRoleRoute,
  isSuperAdminRole,
  loginStaffWithCredentials,
} from '../../lib/staffManagement';
import { replaceBrowserPath } from '../../utils/authGuard';

const RATE_LIMIT_KEY = 'naznet_staff_rate_limit';

interface RateLimitState {
  failedCount: number;
  lockUntil: number;
}

export const StaffLoginScreen: React.FC = () => {
  const { navigateTo } = useApp();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuspendedError, setIsSuspendedError] = useState(false);
  const [lockoutRemaining, setLockoutRemaining] = useState<number>(0);

  // If already logged into an active staff session, route to their exact role dashboard URL
  useEffect(() => {
    const existing = getActiveStaffSession();
    if (existing && existing.status === 'Active') {
      replaceBrowserPath(getStaffRoleRoute(existing.role));
      if (isSuperAdminRole(existing.role)) {
        navigateTo('admin');
      } else {
        navigateTo('staff_dashboard');
      }
    }
  }, [navigateTo]);

  // Rate limit countdown ticker
  useEffect(() => {
    const checkLockout = () => {
      try {
        const raw = sessionStorage.getItem(RATE_LIMIT_KEY);
        if (raw) {
          const data: RateLimitState = JSON.parse(raw);
          const now = Date.now();
          if (data.lockUntil && data.lockUntil > now) {
            setLockoutRemaining(Math.ceil((data.lockUntil - now) / 1000));
            return;
          }
        }
      } catch {
        // ignore
      }
      setLockoutRemaining(0);
    };

    checkLockout();
    const interval = setInterval(checkLockout, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsSuspendedError(false);

    if (lockoutRemaining > 0) {
      setErrorMessage(`Too many attempts, try again in ${lockoutRemaining}s.`);
      return;
    }

    const cleanInput = identifier.trim();
    if (!cleanInput) {
      setErrorMessage('Please enter your Phone Number or Staff Code (e.g. NZN-DLV-8812).');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your staff password.');
      return;
    }

    setIsLoading(true);
    const res = await loginStaffWithCredentials(cleanInput, password);
    setIsLoading(false);

    if (res.success && res.staff) {
      try {
        sessionStorage.removeItem(RATE_LIMIT_KEY);
      } catch {
        // ignore
      }
      replaceBrowserPath(getStaffRoleRoute(res.staff.role));
      if (isSuperAdminRole(res.staff.role)) {
        navigateTo('admin');
      } else {
        navigateTo('staff_dashboard');
      }
      return;
    }

    if (res.suspended) {
      setIsSuspendedError(true);
      setErrorMessage(
        res.error || 'Your staff account is Suspended. Suspended staff cannot log in. Contact Super Admin.'
      );
      return;
    }

    let currentFails = 0;
    try {
      const raw = sessionStorage.getItem(RATE_LIMIT_KEY);
      if (raw) {
        const data: RateLimitState = JSON.parse(raw);
        currentFails = data.failedCount || 0;
      }
    } catch {
      // ignore
    }
    const newFails = currentFails + 1;
    if (newFails >= 5) {
      const lockTime = Date.now() + 60000;
      try {
        sessionStorage.setItem(
          RATE_LIMIT_KEY,
          JSON.stringify({ failedCount: newFails, lockUntil: lockTime })
        );
      } catch {
        // ignore
      }
      setLockoutRemaining(60);
      setErrorMessage('Too many attempts, try again in 60s.');
    } else {
      try {
        sessionStorage.setItem(
          RATE_LIMIT_KEY,
          JSON.stringify({ failedCount: newFails, lockUntil: 0 })
        );
      } catch {
        // ignore
      }
      setErrorMessage(res.error || 'Invalid Phone / Staff Code or Password.');
    }
  };

  const isFormDisabled = isLoading || lockoutRemaining > 0;

  return (
    <div className="min-h-screen bg-[#070312] text-slate-100 flex flex-col justify-between selection:bg-[#4F2EBF]/30 relative overflow-x-hidden font-sans">
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[350px] bg-gradient-to-b from-[#4F2EBF]/20 via-[#AF2EBF]/10 to-transparent blur-3xl pointer-events-none rounded-full" />
      <div className="absolute bottom-0 right-0 w-[400px] h-[300px] bg-purple-900/10 blur-3xl pointer-events-none rounded-full" />

      {/* Top Bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <NaznetLogo variant="white" size="sm" showTagline={false} />
          <span className="hidden sm:inline-block text-[11px] font-bold text-purple-300 border border-purple-500/30 bg-purple-900/30 px-2 py-0.5 rounded-full">
            Naznet Staff Portal
          </span>
        </div>

        <button
          type="button"
          onClick={() => navigateTo('market')}
          className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 text-xs font-bold transition shadow-xs cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 text-purple-400" />
          <span>Back to Naznet Market</span>
        </button>
      </header>

      {/* Main Centered Login Card */}
      <main className="relative z-10 flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-[430px] bg-slate-900/95 border border-slate-800/90 rounded-3xl p-6 sm:p-8 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.8),0_0_40px_rgba(79,46,191,0.15)] backdrop-blur-xl">
          <div className="flex flex-col items-center text-center mb-6">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#4F2EBF] to-[#AF2EBF] p-0.5 shadow-lg shadow-purple-900/40 mb-3 flex items-center justify-center">
              <div className="w-full h-full bg-[#0F0826] rounded-[14px] flex items-center justify-center">
                <ShieldCheck className="w-7 h-7 text-[#AF2EBF]" />
              </div>
            </div>

            <div className="flex items-center gap-1.5 mb-1 flex-wrap justify-center">
              <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                Staff Login
              </h1>
              <span className="text-[10px] bg-[#FF7A00] text-white px-2 py-0.5 rounded-md font-bold uppercase tracking-wider">
                Role Access
              </span>
            </div>
            {(() => {
              let roleLabel: string | null = null;
              try {
                const params = new URLSearchParams(window.location.search);
                const roleParam = String(params.get('role') || '').trim().toLowerCase();
                const branchParam = String(params.get('branch') || '').trim().toLowerCase();
                const pathLower = window.location.pathname.toLowerCase();
                const roleFromPath = getStaffRoleFromPath(pathLower);
                if (roleParam === 'admin' || pathLower === '/admin' || pathLower.startsWith('/admin/')) {
                  roleLabel = 'Super Admin Portal';
                } else if (roleFromPath) {
                  roleLabel = `${getStaffRoleDefinition(roleFromPath).shortLabel} Portal`;
                } else if (roleParam === 'branch-manager' || roleParam === 'branch_manager' || branchParam === 'manager') {
                  roleLabel = 'Branch Manager Portal';
                } else if (roleParam === 'rider') {
                  roleLabel = 'Delivery Rider Portal';
                } else if (roleParam === 'delivery-manager' || roleParam === 'delivery_manager') {
                  roleLabel = 'Delivery Manager Portal';
                } else if (roleParam) {
                  roleLabel = roleParam.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                }
              } catch {}
              if (!roleLabel) return null;
              return (
                <div className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-purple-500/20 border border-purple-400/40 text-[11px] font-black text-purple-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Selected Role: {roleLabel}</span>
                </div>
              );
            })()}
            <p className="text-xs text-slate-400 max-w-xs">
              Sign in using your <strong className="text-slate-200">Phone Number</strong> or{' '}
              <strong className="text-amber-300 font-mono">Staff Code (NZN-...)</strong> and password.
            </p>
          </div>

          {lockoutRemaining > 0 && (
            <div className="mb-4 p-3 rounded-2xl bg-amber-950/70 border border-amber-800/80 text-amber-200 text-xs flex items-center gap-2.5">
              <Clock className="w-4 h-4 text-amber-400 shrink-0 animate-spin" />
              <div>
                <span className="font-bold">Too many failed attempts.</span>
                <span className="block text-[11px] text-amber-300">
                  Try again in {lockoutRemaining} seconds.
                </span>
              </div>
            </div>
          )}

          {errorMessage && lockoutRemaining === 0 && (
            <div className="mb-4 p-3 rounded-2xl bg-rose-950/70 border border-rose-800/80 text-rose-200 text-xs flex items-start gap-2.5">
              {isSuspendedError ? (
                <Ban className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              )}
              <div className="leading-snug break-words">{errorMessage}</div>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                Phone Number or Staff Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="080XXXXXXXX or NZN-DLV-8812"
                  value={identifier}
                  disabled={isFormDisabled}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 bg-slate-950/80 border border-slate-700/80 rounded-2xl text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF] focus:ring-1 focus:ring-[#AF2EBF] transition disabled:opacity-50"
                  required
                  autoComplete="username"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-300">Password</label>
                <span className="text-[10px] text-slate-500">Case-sensitive</span>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  disabled={isFormDisabled}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-10 py-3 bg-slate-950/80 border border-slate-700/80 rounded-2xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-[#AF2EBF] focus:ring-1 focus:ring-[#AF2EBF] transition font-mono disabled:opacity-50"
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  disabled={isFormDisabled}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition cursor-pointer disabled:opacity-40"
                  aria-label="Toggle password visibility"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isFormDisabled}
              className="w-full py-3.5 bg-gradient-to-r from-[#4F2EBF] to-[#AF2EBF] hover:from-[#4323A8] hover:to-[#9B23AB] active:scale-[0.99] text-white font-black text-xs rounded-2xl shadow-lg shadow-purple-900/40 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Verifying Staff Credentials...</span>
                </>
              ) : lockoutRemaining > 0 ? (
                <>
                  <Clock className="w-4 h-4" />
                  <span>Locked ({lockoutRemaining}s)</span>
                </>
              ) : (
                <>
                  <span>Sign In to Staff Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-800/80 text-center">
            <p className="text-[11px] text-slate-400">
              After sign-in, you will only see tools permitted for your assigned role.
            </p>
          </div>
        </div>
      </main>

      <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 py-4 text-center text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-slate-900">
        <div className="text-[11px]">
          © {new Date().getFullYear()} Naznet Market Nigeria • Role-Based Staff Portal
        </div>
        <button
          type="button"
          onClick={() => navigateTo('auth')}
          className="text-slate-400 hover:text-purple-400 transition cursor-pointer text-[11px]"
        >
          Customer / Merchant Login →
        </button>
      </footer>
    </div>
  );
};
