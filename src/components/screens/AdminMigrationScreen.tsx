import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { MigrationManager } from '../admin/MigrationManager';
import { isBuilderMode, isUserAdmin, replaceBrowserPath } from '../../utils/authGuard';
import { ArrowLeft, Database, ShieldCheck, CheckCircle2 } from 'lucide-react';

export const AdminMigrationScreen: React.FC = () => {
  const { user, navigateTo, setAuthMode } = useApp();
  const hasAdminAccess = isBuilderMode() || isUserAdmin(user);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Strict route guard in Public Mode: redirect non-admins immediately to /login
  useEffect(() => {
    if (!hasAdminAccess) {
      setAuthMode('login');
      replaceBrowserPath('/login');
      navigateTo('auth');
    }
  }, [hasAdminAccess, navigateTo, setAuthMode]);

  if (!hasAdminAccess) {
    return null;
  }

  const handleNotify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 bg-slate-900 border border-emerald-500/40 text-emerald-200 px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Top Admin Header */}
      <header className="bg-slate-900/90 border-b border-slate-800 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 sticky top-0 z-30 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigateTo('admin')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Admin Dashboard</span>
          </button>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-purple-600/20 border border-purple-500/30 flex items-center justify-center text-purple-300">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-sm font-black text-white leading-tight">Admin Migration</h1>
              <p className="text-[11px] text-slate-400">PocketBase Database Migration Console</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Admin Access</span>
          </span>
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition"
          >
            Back to App
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6">
        <MigrationManager
          onNotify={handleNotify}
          onOpenMarket={() => navigateTo('market')}
          onOpenUsers={() => navigateTo('admin')}
        />
      </main>
    </div>
  );
};
