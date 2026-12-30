import React, { useState, useEffect, useCallback, useRef } from 'react';
import Navbar from './components/Navbar.jsx';
import HomePage from './components/HomePage.jsx';
import AmcDetailPage from './components/AmcDetailPage.jsx';
import DataManagementPage from './components/DataManagementPage.jsx';
import HistoryPage from './components/HistoryPage.jsx';
import ControlPage from './components/ControlPage.jsx';
import LoginModal from './components/LoginModal.jsx';

const ADMIN_VIEWS = { '#/data': 'data', '#/history': 'history', '#/control': 'control' };

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [role, setRole] = useState(null); // null | 'user' | 'admin'
  const isAdmin = role === 'admin';

  const [currentView, setCurrentView] = useState('home'); // 'home' | 'amc' | 'data' | 'history' | 'control'
  const [selectedAmcSlug, setSelectedAmcSlug] = useState(null);
  const [highlightScheme, setHighlightScheme] = useState(null);

  // Persisted homepage state so "BACK TO DIRECTORY" & browser Back restore exact selections & results
  const [homeAmcSlug, setHomeAmcSlug] = useState(null);
  const [homeFundType, setHomeFundType] = useState(null);
  const [submittedSearch, setSubmittedSearch] = useState(null);

  const [directory, setDirectory] = useState(null);
  const [searchIndex, setSearchIndex] = useState(null);
  const [amcData, setAmcData] = useState(null);
  const [loadingAmc, setLoadingAmc] = useState(false);

  const currentViewRef = useRef('home');
  const selectedAmcSlugRef = useRef(null);
  const homeScrollYRef = useRef(0);
  const shouldRestoreScrollRef = useRef(false);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    selectedAmcSlugRef.current = selectedAmcSlug;
  }, [selectedAmcSlug]);

  // Restore exact homepage scroll position when returning from AMC or Data Management page
  useEffect(() => {
    if (currentView === 'home' && shouldRestoreScrollRef.current) {
      shouldRestoreScrollRef.current = false;
      const targetY = homeScrollYRef.current || 0;
      requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, behavior: 'instant' });
      });
    }
  }, [currentView]);

  const loadDirectoryAndSearch = useCallback(async () => {
    const [dirResponse, idxResponse] = await Promise.all([
      fetch('/api/directory'),
      fetch('/api/search-index'),
    ]);
    if (dirResponse.status === 401 || idxResponse.status === 401) {
      setRole(null);
      setDirectory(null);
      setSearchIndex(null);
      return;
    }
    const [dirRes, idxRes] = await Promise.all([dirResponse.json(), idxResponse.json()]);
    setDirectory(dirRes);
    setSearchIndex(idxRes);
  }, []);

  // Check existing login session on startup (fetches NO brokerage data until authenticated)
  useEffect(() => {
    let active = true;
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setAuthConfigured(data.authConfigured !== false);
        if (data.authenticated && (data.role === 'admin' || data.role === 'user')) {
          setRole(data.role);
        } else {
          setRole(null);
        }
      })
      .catch(() => {
        if (active) setRole(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleLoginSuccess = useCallback((loggedInRole) => {
    setRole(loggedInRole);
    setCurrentView('home');
    setSelectedAmcSlug(null);
    setHighlightScheme(null);
    setAmcData(null);
    if (window.location.hash !== '#/') {
      window.location.hash = '#/';
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch { /* ignore */ }
    setRole(null);
    setDirectory(null);
    setSearchIndex(null);
    setAmcData(null);
    setSelectedAmcSlug(null);
    setHighlightScheme(null);
    setHomeAmcSlug(null);
    setHomeFundType(null);
    setSubmittedSearch(null);
    setCurrentView('home');
    if (window.location.hash !== '#/') {
      window.location.hash = '#/';
    }
  }, []);

  const openAmcPage = useCallback(async (slug, schemeToHighlight = null) => {
    if (currentViewRef.current === 'home') {
      homeScrollYRef.current = window.scrollY;
    }
    selectedAmcSlugRef.current = slug;
    currentViewRef.current = 'amc';
    setSelectedAmcSlug(slug);
    setHighlightScheme(schemeToHighlight);
    setCurrentView('amc');

    const targetHash = `#/amc/${encodeURIComponent(slug)}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
    setLoadingAmc(true);
    try {
      const res = await fetch(`/api/amcs/${encodeURIComponent(slug)}`);
      if (res.status === 401) {
        setRole(null);
        setAmcData(null);
        return;
      }
      if (!res.ok) {
        setAmcData(res.status === 403 ? { undealt: true } : null);
      } else {
        const data = await res.json();
        setAmcData(data);
      }
    } finally {
      setLoadingAmc(false);
    }
  }, []);

  const returnToDirectory = useCallback(() => {
    shouldRestoreScrollRef.current = true;
    selectedAmcSlugRef.current = null;
    currentViewRef.current = 'home';
    setCurrentView('home');
    setSelectedAmcSlug(null);
    setHighlightScheme(null);
    setAmcData(null);
    if (window.location.hash !== '#/') {
      window.location.hash = '#/';
    }
  }, []);

  const navigateDataMgmt = useCallback(() => {
    if (!isAdmin) return;
    if (currentViewRef.current === 'home') {
      homeScrollYRef.current = window.scrollY;
    }
    selectedAmcSlugRef.current = null;
    currentViewRef.current = 'data';
    setCurrentView('data');
    setSelectedAmcSlug(null);
    setHighlightScheme(null);
    if (window.location.hash !== '#/data') {
      window.location.hash = '#/data';
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [isAdmin]);

  const handleSubmitMasterSearch = useCallback((query, results) => {
    homeScrollYRef.current = 0;
    shouldRestoreScrollRef.current = false;
    setSubmittedSearch({ query, results });
    selectedAmcSlugRef.current = null;
    currentViewRef.current = 'home';
    setCurrentView('home');
    setSelectedAmcSlug(null);
    setHighlightScheme(null);
    setAmcData(null);
    if (window.location.hash !== '#/') {
      window.location.hash = '#/';
    }
  }, []);

  useEffect(() => {
    if (!role) return;
    loadDirectoryAndSearch();
  }, [role, loadDirectoryAndSearch]);

  useEffect(() => {
    if (!role) return;
    const handleHash = () => {
      const h = window.location.hash || '#/';
      if (h.startsWith('#/amc/')) {
        const slug = decodeURIComponent(h.replace('#/amc/', ''));
        if (slug && (slug !== selectedAmcSlugRef.current || currentViewRef.current !== 'amc')) {
          openAmcPage(slug, null);
        }
      } else if (ADMIN_VIEWS[h]) {
        const view = ADMIN_VIEWS[h];
        if (!isAdmin) {
          window.location.hash = '#/';
          setCurrentView('home');
          return;
        }
        if (currentViewRef.current !== view) {
          if (currentViewRef.current === 'home') {
            homeScrollYRef.current = window.scrollY;
          }
          currentViewRef.current = view;
          selectedAmcSlugRef.current = null;
          setSelectedAmcSlug(null);
          setCurrentView(view);
        }
      } else {
        if (currentViewRef.current !== 'home') {
          shouldRestoreScrollRef.current = true;
          selectedAmcSlugRef.current = null;
          currentViewRef.current = 'home';
          setCurrentView('home');
          setSelectedAmcSlug(null);
          setHighlightScheme(null);
          setAmcData(null);
        }
      }
    };
    window.addEventListener('hashchange', handleHash);
    handleHash();
    return () => window.removeEventListener('hashchange', handleHash);
  }, [role, isAdmin, openAmcPage]);

  // Someone returning to a tab left open since before an update should see the new data
  useEffect(() => {
    if (!role) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') loadDirectoryAndSearch().catch(() => {});
    };
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => document.removeEventListener('visibilitychange', refreshIfVisible);
  }, [role, loadDirectoryAndSearch]);

  const handleRefreshAll = async () => {
    await loadDirectoryAndSearch();
    if (selectedAmcSlug) {
      await openAmcPage(selectedAmcSlug, highlightScheme);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#080808] text-[#D4AF37] flex items-center justify-center text-sm tracking-wide">
        Loading BrokeUp...
      </div>
    );
  }

  if (!role) {
    return <LoginModal authConfigured={authConfigured} onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="min-h-screen bg-[#080808] text-[#D4AF37] flex flex-col">
      <Navbar
        role={role}
        onLogout={handleLogout}
        currentView={currentView}
        onNavigateHome={returnToDirectory}
        onNavigateDataMgmt={navigateDataMgmt}
        onNavigateControl={() => { window.location.hash = '#/control'; window.scrollTo(0, 0); }}
        searchIndex={searchIndex}
        onSelectAmc={(slug) => openAmcPage(slug, null)}
        onSelectScheme={(amcSlug, normalizedScheme) => openAmcPage(amcSlug, normalizedScheme)}
        onSubmitSearch={handleSubmitMasterSearch}
        verificationCount={isAdmin ? (directory?.counters?.verificationCount || 0) + (directory?.counters?.conflictCount || 0) : 0}
      />

      <div className="flex-1">
        {currentView === 'home' && (
          <HomePage
            directory={directory}
            searchIndex={searchIndex}
            selectedAmcSlug={homeAmcSlug}
            onChangeAmcSlug={setHomeAmcSlug}
            selectedFundType={homeFundType}
            onChangeFundType={setHomeFundType}
            submittedSearch={submittedSearch}
            onClearSubmittedSearch={() => setSubmittedSearch(null)}
            onOpenAmc={(slug) => openAmcPage(slug, null)}
            onSelectScheme={(amcSlug, normalizedScheme) => openAmcPage(amcSlug, normalizedScheme)}
          />
        )}

        {currentView === 'amc' && (
          <AmcDetailPage
            isAdmin={isAdmin}
            amcData={amcData}
            loading={loadingAmc}
            updatedOn={directory?.meta?.dataMonth || ''}
            highlightScheme={highlightScheme}
            onClearHighlight={() => setHighlightScheme(null)}
            onBackHome={returnToDirectory}
          />
        )}

        {currentView === 'data' && isAdmin && (
          <DataManagementPage
            directory={directory}
            onRefreshAll={handleRefreshAll}
            onBackHome={returnToDirectory}
            onOpenHistory={() => { window.location.hash = '#/history'; window.scrollTo(0, 0); }}
          />
        )}

        {currentView === 'control' && isAdmin && <ControlPage onBackHome={returnToDirectory} />}

        {currentView === 'history' && isAdmin && (
          <HistoryPage
            directory={directory}
            searchIndex={searchIndex}
            onRefreshAll={handleRefreshAll}
            onBack={navigateDataMgmt}
          />
        )}
      </div>

      <footer className="border-t border-[#D4AF37]/15 bg-[#0A0A0A] py-4 px-4 sm:px-6 text-center text-[11px] text-[#7E7E7E]">
        <span className="text-[#D4AF37] font-semibold">BrokeUp — Brokerage Update</span> • Source-Only Mutual Fund Brokerage Database • Zero GST Calculation Policy
      </footer>
    </div>
  );
}
