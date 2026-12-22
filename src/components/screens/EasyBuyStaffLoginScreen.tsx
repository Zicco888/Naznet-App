import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  AlertTriangle,
  Users,
  ShoppingBag,
  KeyRound,
  Loader2,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  fetchEasyBuyBootstrapStatus,
  claimEasyBuyPortalBootstrap,
  loginEasyBuyStaff,
  getActiveEasyBuyStaffSession,
  type EasyBuyBootstrapRosterItem,
} from '../../lib/easyBuyStaffApi';
import { EASYBUY_ROLE_META } from '../../lib/easyBuyStaffTypes';
import { replaceBrowserPath } from '../../utils/authGuard';

export const EasyBuyStaffLoginScreen: React.FC = () => {
  const { navigateTo } = useApp();

  const [loadingStatus, setLoadingStatus] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [roster, setRoster] = useState<EasyBuyBootstrapRosterItem[]>([]);

  // Login form (3 required fields: Staff Code + Email + Password)
  const [personalCode, setPersonalCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run setup form
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    replaceBrowserPath('/easybuy-staff-login');
    const existing = getActiveEasyBuyStaffSession();
    if (existing && existing.staff.status === 'active') {
      const targetRoute = EASYBUY_ROLE_META[existing.staff.role]?.route || '/easybuy-ceo';
      replaceBrowserPath(targetRoute);
      navigateTo(existing.staff.role);
      return;
    }

    let mounted = true;
    fetchEasyBuyBootstrapStatus().then((st) => {
      if (!mounted) return;
      setNeedsBootstrap(st.needsBootstrap);
      setRoster(st.roster);
      setLoadingStatus(false);
    });
    return () => {
      mounted = false;
    };
  }, [navigateTo]);

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (setupPassword.trim().length < 6) {
      setErrorMsg('Please choose a password with at least 6 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    const res = await claimEasyBuyPortalBootstrap(setupPassword.trim());
    setSubmitting(false);
    if (!res.success || !res.staff) {
      setErrorMsg(res.message || 'Could not initialize EasyBuy Staff Portal.');
      return;
    }
    setSuccessMsg(res.message || 'Portal initialized! Redirecting to EasyBuy CEO Dashboard...');
    const targetRole = res.staff.role;
    const targetRoute = res.dashboardRoute || EASYBUY_ROLE_META[targetRole].route;
    replaceBrowserPath(targetRoute);
    navigateTo(targetRole);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const codeTrimmed = personalCode.trim().toUpperCase();
    if (!codeTrimmed || !email.trim() || !password.trim()) {
      setErrorMsg('Please enter your Staff Code, Email, and Password.');
      return;
    }

    setSubmitting(true);
    const res = await loginEasyBuyStaff(codeTrimmed, email.trim(), password.trim());
    setSubmitting(false);

    if (!res.success || !res.staff) {
      setErrorMsg(res.message || 'Invalid EasyBuy staff credentials.');
      return;
    }

    const targetRole = res.staff.role;
    const targetRoute = res.dashboardRoute || EASYBUY_ROLE_META[targetRole].route;
    replaceBrowserPath(targetRoute);
    navigateTo(targetRole);
  };

  return (
    <div className="min-h-screen bg-[#090414] text-white flex flex-col">
      {/* Top Bar */}
      <header className="px-4 sm:px-6 py-4 border-b border-purple-900/50 bg-[#120824] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#AF2EBF] to-[#7B57FF] flex items-center justify-center shadow-lg shadow-purple-900/40">
            <ShoppingBag className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-sm sm:text-base font-black tracking-tight text-white">
              Naznet EasyBuy Staff Portal
            </h1>
            <p className="text-[11px] text-purple-300">
              EasyBuy Operations Only • 12 Dedicated Department Dashboards
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            replaceBrowserPath('/easybuy');
            navigateTo('easybuy');
          }}
          className="px-3 py-1.5 rounded-xl bg-purple-950/70 hover:bg-purple-900 border border-purple-700/60 text-xs font-bold text-purple-200 flex items-center gap-1.5 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to EasyBuy</span>
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Login or First-Run Setup Card */}
        <section className="lg:col-span-5 bg-[#140b29] border border-purple-800/60 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-purple-600/20 border border-purple-500/40 flex items-center justify-center text-purple-300">
              {needsBootstrap ? <KeyRound className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-base font-black text-white">
                {needsBootstrap ? 'First-Run EasyBuy Staff Setup' : 'EasyBuy Staff Sign In'}
              </h2>
              <p className="text-xs text-purple-300">
                {needsBootstrap
                  ? 'Create the initial encrypted staff portal password (one-time setup)'
                  : 'One login redirects automatically to your assigned role dashboard'}
              </p>
            </div>
          </div>

          {loadingStatus ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-purple-300">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Checking EasyBuy portal status...</span>
            </div>
          ) : needsBootstrap ? (
            <form onSubmit={handleBootstrapSubmit} className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-xs text-amber-200 leading-relaxed">
                <p className="font-bold text-amber-300 mb-1">Initial Portal Activation</p>
                Set your initial EasyBuy staff portal password below. It is securely hashed with{' '}
                <strong>scrypt</strong> on the server and signs you in as{' '}
                <strong>EasyBuy CEO (Nazif Bello — STAFF-EB-001)</strong>, where you can assign
                unique passwords to each department staff.
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Initial Staff Portal Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Confirm Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-4 py-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                />
                <span>Show password</span>
              </label>

              {errorMsg && (
                <div className="p-3 rounded-2xl bg-rose-950/80 border border-rose-500/60 text-rose-200 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] hover:brightness-110 text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg transition disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Activate EasyBuy Portal &amp; Enter CEO Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">
                  Staff Code * <span className="text-purple-400 font-normal">(Personal Security Code)</span>
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-purple-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={personalCode}
                    onChange={(e) => setPersonalCode(e.target.value.toUpperCase())}
                    placeholder="e.g. EB-CEO-001-4821"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-4 py-3 text-xs font-mono font-bold text-emerald-300 placeholder-slate-500 uppercase tracking-wider focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Staff Email *</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. ceo@easybuy.com"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-4 py-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300">Password *</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your EasyBuy staff password"
                    className="w-full bg-slate-950 border border-slate-800 rounded-2xl pl-10 pr-10 py-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-2xl bg-rose-950/80 border border-rose-500/60 text-rose-200 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3 rounded-2xl bg-emerald-950/80 border border-emerald-500/60 text-emerald-200 text-xs flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#AF2EBF] to-[#7B57FF] hover:brightness-110 text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg transition disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Sign In to EasyBuy Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Strict Role Isolation: Every staff account can access ONLY its assigned EasyBuy
                department route. Attempting to open another department URL displays Access Denied.
              </p>
            </form>
          )}
        </section>

        {/* Right: 14-Member EasyBuy Staff Directory (Click any row to fill Email — Password stays private) */}
        <section className="lg:col-span-7 bg-[#140b29] border border-purple-800/60 rounded-3xl p-5 shadow-2xl space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-400" />
              <h3 className="text-sm font-black text-white">EasyBuy Department Staff Directory</h3>
            </div>
            <span className="text-[10px] font-bold text-purple-300 bg-purple-950/70 border border-purple-700/50 px-2.5 py-1 rounded-full">
              {roster.length} Staff • 12 Dedicated Routes
            </span>
          </div>

          <p className="text-[11px] text-slate-400">
            Select any staff row below to pre-fill their email, then enter your personal{' '}
            <strong className="text-emerald-300">Staff Code</strong> (e.g.{' '}
            <span className="font-mono">EB-FIN-003-XXXX</span>) and password to sign in.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[520px] overflow-y-auto pr-1 scrollbar-none">
            {roster.map((item) => {
              const isSelected = email.toLowerCase() === item.email.toLowerCase();
              const isSuspended = item.status === 'suspended';
              return (
                <button
                  key={item.staffCode}
                  type="button"
                  onClick={() => {
                    setEmail(item.email);
                    setErrorMsg(null);
                  }}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                    isSelected
                      ? 'bg-purple-900/50 border-purple-400 shadow-md'
                      : 'bg-slate-950/80 border-slate-800 hover:border-purple-600/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-white truncate">{item.name}</span>
                    <span
                      className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase shrink-0 ${
                        isSuspended
                          ? 'bg-rose-950 text-rose-300 border border-rose-500/50'
                          : 'bg-purple-950 text-purple-200 border border-purple-700/50'
                      }`}
                    >
                      {isSuspended ? 'Suspended' : item.staffCode}
                    </span>
                  </div>
                  <p className="text-[11px] font-bold text-amber-300 truncate mt-0.5">
                    {item.roleTitle}
                  </p>
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-slate-400">
                    <span className="truncate">{item.email}</span>
                    <span className="font-mono text-emerald-400 shrink-0">{item.route}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
};
