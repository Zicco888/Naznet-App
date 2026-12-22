import React, { useState, useRef, useEffect } from 'react';
import {
  Database,
  Play,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  KeyRound,
  Eye,
  EyeOff,
  Store,
  RefreshCw,
  Shield,
  ChevronDown,
  ChevronUp,
  Users,
  Lock,
} from 'lucide-react';
import {
  SUPABASE_MIGRATION_URL,
  POCKETBASE_MIGRATION_URL,
  TEMPORARY_MIGRATED_USER_PASSWORD,
  MigrationLogEntry,
  MigrationProgressState,
  MigrationSummary,
  UsersMigrationSummary,
  runSupabaseToPocketBaseAutoMigration,
  runSupabaseUsersMigration,
} from '../../lib/autoMigration';

interface MigrationManagerProps {
  onNotify?: (msg: string) => void;
  onOpenMarket?: () => void;
  onOpenUsers?: () => void;
}

export const MigrationManager: React.FC<MigrationManagerProps> = ({
  onNotify,
  onOpenMarket,
  onOpenUsers,
}) => {
  const [supabaseKey, setSupabaseKey] = useState('');
  const [showKey, setShowKey] = useState(false);

  // Users Migration: Supabase Service Role Key (kept strictly in transient component state)
  const [serviceRoleKey, setServiceRoleKey] = useState('');
  const [showServiceRoleKey, setShowServiceRoleKey] = useState(false);

  // Optional PocketBase Superuser credentials (only needed if PocketBase requires auth to auto-create missing collections/fields)
  const [showPbAdminBox, setShowPbAdminBox] = useState(false);
  const [pbAdminEmail, setPbAdminEmail] = useState('');
  const [pbAdminPassword, setPbAdminPassword] = useState('');
  const [showPbPassword, setShowPbPassword] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [runningMode, setRunningMode] = useState<'data' | 'users' | null>(null);
  const [progress, setProgress] = useState<MigrationProgressState>({
    currentTable: '',
    currentIndex: 0,
    currentTotal: 0,
    overallPercent: 0,
    statusText: 'Ready to start auto migration.',
  });
  const [logs, setLogs] = useState<MigrationLogEntry[]>([]);
  const [summary, setSummary] = useState<MigrationSummary | null>(null);
  const [usersSummary, setUsersSummary] = useState<UsersMigrationSummary | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [usersFormError, setUsersFormError] = useState<string | null>(null);

  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length]);

  const handleStartMigration = async () => {
    const cleanKey = supabaseKey.trim();
    if (!cleanKey) {
      setFormError('Please paste your Supabase Publishable Key first.');
      return;
    }

    setFormError(null);
    setUsersFormError(null);
    setSummary(null);
    setLogs([]);
    setIsRunning(true);
    setRunningMode('data');
    setProgress({
      currentTable: 'vendors',
      currentIndex: 0,
      currentTotal: 0,
      overallPercent: 2,
      statusText: 'Connecting to Supabase & PocketBase...',
    });

    try {
      const result = await runSupabaseToPocketBaseAutoMigration({
        supabaseKey: cleanKey,
        pbAdminEmail: pbAdminEmail.trim() || undefined,
        pbAdminPassword: pbAdminPassword.trim() || undefined,
        onLog: (entry) => {
          setLogs((prev) => [...prev, entry]);
        },
        onProgress: (nextProgress) => {
          setProgress(nextProgress);
        },
      });

      setSummary(result);
      if (result.needsPbAdminAuth) {
        setShowPbAdminBox(true);
      }
      onNotify?.(result.summaryMessage);
    } catch (err: any) {
      const msg = err?.message || 'Migration failed unexpectedly.';
      setFormError(msg);
      setLogs((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          time: new Date().toLocaleTimeString(),
          level: 'error',
          message: msg,
        },
      ]);
    } finally {
      setIsRunning(false);
      setRunningMode(null);
    }
  };

  const handleMigrateUsersOnly = async () => {
    const cleanServiceKey = serviceRoleKey.trim();
    if (!cleanServiceKey) {
      setUsersFormError('Please paste your Supabase Service Role Key (sb_secret_...) first.');
      return;
    }

    setUsersFormError(null);
    setFormError(null);
    setUsersSummary(null);
    setLogs([]);
    setIsRunning(true);
    setRunningMode('users');
    setProgress({
      currentTable: 'users',
      currentIndex: 0,
      currentTotal: 0,
      overallPercent: 2,
      statusText: 'Fetching users from Supabase Auth Admin API...',
    });

    try {
      const result = await runSupabaseUsersMigration({
        serviceRoleKey: cleanServiceKey,
        pbAdminEmail: pbAdminEmail.trim() || undefined,
        pbAdminPassword: pbAdminPassword.trim() || undefined,
        onLog: (entry) => {
          setLogs((prev) => [...prev, entry]);
        },
        onProgress: (nextProgress) => {
          setProgress(nextProgress);
        },
      });

      setUsersSummary(result);
      if (result.needsPbAdminAuth) {
        setShowPbAdminBox(true);
      }
      onNotify?.(result.summaryMessage);
    } catch (err: any) {
      const msg = err?.message || 'Users migration failed unexpectedly.';
      setUsersFormError(msg);
      setLogs((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          time: new Date().toLocaleTimeString(),
          level: 'error',
          message: msg,
        },
      ]);
    } finally {
      setIsRunning(false);
      setRunningMode(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Endpoints Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-[#4F2EBF] to-[#AF2EBF] flex items-center justify-center text-white shrink-0 shadow-md">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-white">
              One-Click Supabase → PocketBase Auto Migration
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Migrate tables (vendors, products, orders, order_items, profiles, categories) and Auth users directly into PocketBase with automatic duplicate skipping (<code className="text-purple-300">old_id</code>).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-slate-800 text-emerald-400">
            {SUPABASE_MIGRATION_URL.replace('https://', '')}
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span className="px-2.5 py-1 rounded-xl bg-slate-950 border border-purple-700/50 text-purple-300">
            {POCKETBASE_MIGRATION_URL.replace('https://', '')}
          </span>
        </div>
      </div>

      {/* Main Data Migration Control Card */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
        <div className="space-y-2">
          <label
            htmlFor="supabase-publishable-key-input"
            className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider"
          >
            <KeyRound className="w-4 h-4 text-purple-400" />
            <span>Supabase Publishable Key</span>
          </label>
          <div className="relative">
            <input
              id="supabase-publishable-key-input"
              type={showKey ? 'text' : 'password'}
              value={supabaseKey}
              onChange={(e) => {
                setSupabaseKey(e.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Paste your sb_publishable_... key here"
              disabled={isRunning}
              className="w-full bg-slate-950 border border-slate-700 focus:border-purple-500 rounded-2xl px-4 py-3.5 pr-12 text-sm text-white font-mono placeholder:text-slate-500 outline-none transition disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white cursor-pointer"
              title={showKey ? 'Hide key' : 'Show key'}
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {formError && (
            <p className="text-xs text-rose-400 font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{formError}</span>
            </p>
          )}
        </div>

        {/* Optional PocketBase Admin Login (auto-expands if PocketBase blocks creating missing tables or fields) */}
        <div className="border border-slate-800 rounded-2xl bg-slate-950/60 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPbAdminBox((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              <span>
                PocketBase Admin Login (Optional — auto-creates missing tables &amp; sets verified / old_id fields)
              </span>
            </span>
            {showPbAdminBox ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showPbAdminBox && (
            <div className="px-4 pb-4 pt-1 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-800/80">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  PocketBase Superuser Email
                </label>
                <input
                  type="email"
                  value={pbAdminEmail}
                  onChange={(e) => setPbAdminEmail(e.target.value)}
                  placeholder="admin@yourdomain.com"
                  disabled={isRunning}
                  className="w-full bg-slate-900 border border-slate-700 focus:border-purple-500 rounded-xl px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  PocketBase Superuser Password
                </label>
                <div className="relative">
                  <input
                    type={showPbPassword ? 'text' : 'password'}
                    value={pbAdminPassword}
                    onChange={(e) => setPbAdminPassword(e.target.value)}
                    placeholder="PocketBase Admin password"
                    disabled={isRunning}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-purple-500 rounded-xl px-3 py-2 pr-9 text-xs text-white placeholder:text-slate-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPbPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPbPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Start Data Migration Button */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isRunning}
            onClick={handleStartMigration}
            className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#4F2EBF] via-[#7B2EBF] to-[#AF2EBF] hover:brightness-110 text-white font-black text-sm shadow-lg shadow-purple-900/40 flex items-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isRunning && runningMode === 'data' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Migrating Data...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>Start Auto Migration</span>
              </>
            )}
          </button>

          {summary && onOpenMarket && (
            <button
              type="button"
              onClick={onOpenMarket}
              className="px-5 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center gap-2 transition cursor-pointer shadow-md"
            >
              <Store className="w-4 h-4" />
              <span>Open Naznet Market Now</span>
            </button>
          )}
        </div>
      </div>

      {/* Users Migration Control Card */}
      <div className="bg-slate-900 border border-indigo-500/30 rounded-3xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-white">
              Users Migration (Supabase Auth → PocketBase users)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Fetches all users from Supabase Auth Admin API (<code className="text-indigo-300">/auth/v1/admin/users</code>) and creates them in PocketBase <code className="text-indigo-300">users</code>. Existing users (same <code className="text-indigo-300">old_id</code> or <code className="text-indigo-300">email</code>) are skipped automatically.
            </p>
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-amber-950/40 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Hashed Supabase passwords are <strong>never</strong> copied. Migrated users will log in with temporary password{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-950 text-amber-300 font-mono font-bold">
              {TEMPORARY_MIGRATED_USER_PASSWORD}
            </code>{' '}
            and must change it on first login.
          </span>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="supabase-service-role-key-input"
            className="flex items-center gap-2 text-xs font-bold text-slate-200 uppercase tracking-wider"
          >
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <span>Supabase Service Role Key</span>
          </label>
          <div className="relative">
            <input
              id="supabase-service-role-key-input"
              type={showServiceRoleKey ? 'text' : 'password'}
              value={serviceRoleKey}
              onChange={(e) => {
                setServiceRoleKey(e.target.value);
                if (usersFormError) setUsersFormError(null);
              }}
              placeholder="Paste your sb_secret_... Service Role Key here"
              disabled={isRunning}
              autoComplete="off"
              className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 rounded-2xl px-4 py-3.5 pr-12 text-sm text-white font-mono placeholder:text-slate-500 outline-none transition disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowServiceRoleKey((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white cursor-pointer"
              title={showServiceRoleKey ? 'Hide service role key' : 'Show service role key'}
            >
              {showServiceRoleKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          {usersFormError && (
            <p className="text-xs text-rose-400 font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{usersFormError}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isRunning}
            onClick={handleMigrateUsersOnly}
            className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:brightness-110 text-white font-black text-sm shadow-lg shadow-indigo-900/40 flex items-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isRunning && runningMode === 'users' ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Migrating Users...</span>
              </>
            ) : (
              <>
                <Users className="w-4 h-4" />
                <span>Migrate Users Only</span>
              </>
            )}
          </button>

          {usersSummary && onOpenUsers && (
            <button
              type="button"
              onClick={onOpenUsers}
              className="px-5 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center gap-2 transition cursor-pointer shadow-md"
            >
              <Users className="w-4 h-4" />
              <span>Open Users Overview</span>
            </button>
          )}
        </div>
      </div>

      {/* Shared Live Progress Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-purple-300 flex items-center gap-2">
            {isRunning && <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-400" />}
            <span>{progress.statusText}</span>
          </span>
          <span className="font-mono font-black text-white">{progress.overallPercent}%</span>
        </div>
        <div className="w-full h-3 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 rounded-full ${
              (summary && summary.totalErrors === 0) || (usersSummary && usersSummary.errors === 0)
                ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                : 'bg-gradient-to-r from-[#4F2EBF] via-[#AF2EBF] to-amber-400'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, progress.overallPercent))}%` }}
          />
        </div>
      </div>

      {/* Users Migration Result Summary */}
      {usersSummary && (
        <div className="bg-slate-900 border border-indigo-500/40 rounded-3xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-black text-emerald-300">{usersSummary.summaryMessage}</h3>
              <p className="text-xs text-slate-400 mt-1">
                Users Overview is now synced with PocketBase <code className="text-indigo-300">users</code>. Migrated users can log in with{' '}
                <code className="text-amber-300 font-mono">{TEMPORARY_MIGRATED_USER_PASSWORD}</code> then change their password.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Supabase Users', value: usersSummary.fetched, color: 'text-sky-300' },
              { label: 'Migrated', value: usersSummary.moved, color: 'text-emerald-300' },
              { label: 'Skipped', value: usersSummary.skipped, color: 'text-slate-300' },
              {
                label: 'Errors',
                value: usersSummary.errors,
                color: usersSummary.errors > 0 ? 'text-rose-400' : 'text-emerald-400',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-slate-950 border border-slate-800 rounded-2xl p-3 text-center"
              >
                <div className={`text-xl font-black font-mono ${stat.color}`}>{stat.value}</div>
                <div className="text-[11px] font-bold text-slate-400 mt-0.5">{stat.label}</div>
              </div>
            ))}
          </div>

          {usersSummary.needsPbAdminAuth && (
            <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-600/50 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                PocketBase returned an authorization error while creating users. Expand <strong>PocketBase Admin Login</strong> above, enter your PocketBase Superuser credentials, and click <strong>Migrate Users Only</strong> again (existing users will be skipped automatically).
              </span>
            </div>
          )}
        </div>
      )}

      {/* Data Migration Result Summary Area */}
      {summary && (
        <div className="bg-slate-900 border border-emerald-500/40 rounded-3xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-black text-emerald-300">{summary.summaryMessage}</h3>
              <p className="text-xs text-slate-400 mt-1">
                {summary.profiles > 0 || summary.categories > 0
                  ? `Also moved ${summary.profiles} profiles and ${summary.categories} categories. `
                  : ''}
                Skipped {summary.totalSkipped} existing record(s).{' '}
                {summary.totalErrors > 0
                  ? `${summary.totalErrors} error(s) logged below — review and retry safely (duplicates will be skipped automatically).`
                  : 'All tables synced cleanly with zero errors! Market is already updated.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Vendors', value: summary.vendors, color: 'text-purple-300' },
              { label: 'Products', value: summary.products, color: 'text-emerald-300' },
              { label: 'Orders', value: summary.orders, color: 'text-sky-300' },
              { label: 'Order Items', value: summary.order_items, color: 'text-amber-300' },
              { label: 'Skipped', value: summary.totalSkipped, color: 'text-slate-300' },
              {
                label: 'Errors',
                value: summary.totalErrors,
                color: summary.totalErrors > 0 ? 'text-rose-400' : 'text-emerald-400',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-slate-950 border border-slate-800 rounded-2xl p-3 text-center"
              >
                <div className={`text-xl font-black font-mono ${stat.color}`}>{stat.value}</div>
                <div className="text-[11px] font-bold text-slate-400 mt-0.5">{stat.label}</div>
              </div>
            ))}
          </div>

          {summary.needsPbAdminAuth && (
            <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-600/50 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Some tables do not exist in PocketBase yet (e.g. <strong>orders</strong> or <strong>order_items</strong>) and PocketBase requires Superuser login to auto-create collections. Enter your PocketBase Superuser Email &amp; Password in the box above and click <strong>Start Auto Migration</strong> again — already migrated records will be skipped automatically.
              </span>
            </div>
          )}
        </div>
      )}

      {/* Live Log Area */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-300">
            Live Migration Log ({logs.length})
          </h3>
          {logs.length > 0 && !isRunning && (
            <button
              type="button"
              onClick={() => setLogs([])}
              className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer"
            >
              Clear Log
            </button>
          )}
        </div>

        <div className="bg-slate-950 border border-slate-800/90 rounded-2xl p-4 h-72 overflow-y-auto font-mono text-xs space-y-1.5">
          {logs.length === 0 ? (
            <div className="text-slate-500">
              Paste your Supabase key above and click &quot;Start Auto Migration&quot; or &quot;Migrate Users Only&quot; to begin...
            </div>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.id}
                className={
                  entry.level === 'success'
                    ? 'text-emerald-400'
                    : entry.level === 'error'
                    ? 'text-rose-400'
                    : entry.level === 'warn'
                    ? 'text-amber-300'
                    : entry.level === 'skip'
                    ? 'text-slate-400'
                    : 'text-sky-300'
                }
              >
                <span className="text-slate-600 mr-2">[{entry.time}]</span>
                <span>{entry.message}</span>
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  );
};
