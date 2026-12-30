import React from 'react';
import { Database, LayoutGrid, LogOut, Settings, ShieldCheck } from 'lucide-react';
import FuzzySearchBar from './FuzzySearchBar.jsx';
import BrokeUpLogo from './BrokeUpLogo.jsx';

export default function Navbar({
  role,
  onLogout,
  currentView,
  onNavigateHome,
  onNavigateDataMgmt,
  onNavigateControl,
  searchIndex,
  onSelectAmc,
  onSelectScheme,
  onSubmitSearch,
  verificationCount = 0,
}) {
  const isAdmin = role === 'admin';
  return (
    <header className="sticky top-0 z-40 border-b border-[#D4AF37]/25 bg-[#080808]/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onNavigateHome}
            className="text-left group focus:outline-none cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <BrokeUpLogo className="w-12 h-10 shrink-0 transition-transform duration-200 group-hover:scale-[1.03]" />
              <div>
                <div className="flex items-baseline gap-2.5">
                  <h1 className="text-2xl sm:text-[26px] font-extrabold tracking-tight gold-3d-text leading-none">
                    BrokeUp
                  </h1>
                  <span className="text-xs uppercase tracking-[0.2em] gold-3d-subtitle font-bold">
                    Brokerage Update
                  </span>
                </div>
                <p className="text-[11px] text-[#8E8E8E] tracking-wide flex items-center gap-1.5 mt-1">
                  <ShieldCheck className="w-3 h-3 text-[#D4AF37]/75" />
                  Source-Only Mutual Fund Brokerage Terminal (Incl. & Excl. GST)
                </p>
              </div>
            </div>
          </button>

          <nav className="flex items-center gap-2 lg:ml-6">
            <button
              type="button"
              onClick={onNavigateHome}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide uppercase flex items-center gap-1.5 border transition-all ${
                currentView === 'home' || currentView === 'amc'
                  ? 'bg-[#D4AF37]/15 text-[#F0D278] border-[#D4AF37]/45'
                  : 'bg-[#141414] text-[#A3A3A3] border-[#D4AF37]/15 hover:text-[#D4AF37] hover:border-[#D4AF37]/35'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Directory
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={onNavigateDataMgmt}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide uppercase flex items-center gap-1.5 border transition-all cursor-pointer ${
                  currentView === 'data'
                    ? 'bg-[#D4AF37]/15 text-[#F0D278] border-[#D4AF37]/45'
                    : 'bg-[#141414] text-[#A3A3A3] border-[#D4AF37]/15 hover:text-[#D4AF37] hover:border-[#D4AF37]/35'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                Data Management
                {verificationCount > 0 && (
                  <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 text-[10px]">
                    {verificationCount}
                  </span>
                )}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={onNavigateControl}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold tracking-wide uppercase flex items-center gap-1.5 border transition-all cursor-pointer ${
                  currentView === 'control'
                    ? 'bg-[#D4AF37]/15 text-[#F0D278] border-[#D4AF37]/45'
                    : 'bg-[#141414] text-[#A3A3A3] border-[#D4AF37]/15 hover:text-[#D4AF37] hover:border-[#D4AF37]/35'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                Control
              </button>
            )}
          </nav>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <FuzzySearchBar
            searchIndex={searchIndex}
            onSelectAmc={onSelectAmc}
            onSelectScheme={onSelectScheme}
            onSubmitSearch={onSubmitSearch}
          />
          {role && (
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`hidden sm:inline-flex items-center px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                  isAdmin
                    ? 'bg-[#D4AF37]/15 text-[#F0D278] border-[#D4AF37]/40'
                    : 'bg-[#141414] text-[#A3A3A3] border-[#333333]'
                }`}
              >
                {isAdmin ? 'Admin' : 'User'}
              </span>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out / Switch ID"
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1.5 bg-[#141414] text-[#A3A3A3] border border-[#D4AF37]/20 hover:text-[#F5E7BC] hover:border-[#D4AF37]/50 transition-all cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Switch ID</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
