import React, { useMemo } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Layers,
  Lock,
  SearchX,
  Tag,
  X,
  ArrowUpRight,
} from 'lucide-react';
import SearchableFuzzyDropdown from './SearchableFuzzyDropdown.jsx';
import PeriodInfo from './PeriodInfo.jsx';

export default function HomePage({
  directory,
  searchIndex,
  selectedAmcSlug,
  onChangeAmcSlug,
  selectedFundType,
  onChangeFundType,
  submittedSearch,
  onClearSubmittedSearch,
  onOpenAmc,
  onSelectScheme,
}) {

  const { counters, amcs, meta } = directory || { counters: {}, amcs: [], meta: {} };
  const dataMonth = meta?.dataMonth || '';
  const liveQuarters = meta?.liveQuarters || [];
  const allSchemes = searchIndex?.schemes || [];
  const fundTypeOptions = searchIndex?.fundTypes || [];

  // Dropdown 1 options (all AMCs)
  const amcDropdownOptions = useMemo(() => {
    return amcs.map((a) => ({
      value: a.slug,
      label: a.name,
      shortName: a.shortName,
      aliases: (a.aliases || []).join(' '),
      hasSourceFile: a.hasSourceFile,
      schemesWithBoth: a.schemesWithBoth,
      schemesWithInclGst: a.schemesWithInclGst,
      schemesWithExclGst: a.schemesWithExclGst,
      totalSchemes: a.totalSchemes,
    }));
  }, [amcs]);

  // Dropdown 2 options (dynamically derived from database fund categories/types)
  const fundTypeDropdownOptions = useMemo(() => {
    return fundTypeOptions.map((ft) => ({
      value: ft.name,
      label: ft.name,
      count: ft.count,
    }));
  }, [fundTypeOptions]);

  // Search results are re-read from the latest data so they never show rates from before an update
  const schemeById = useMemo(() => new Map(allSchemes.map((s) => [s.id, s])), [allSchemes]);

  const amcBySlug = useMemo(() => {
    const map = new Map();
    for (const a of amcs) map.set(a.slug, a);
    return map;
  }, [amcs]);

  // Determine whether any dropdown selection or master search query is active
  const hasDropdownSelection = Boolean(selectedAmcSlug || selectedFundType);
  const hasActiveSearch = Boolean(submittedSearch?.query);
  const hasAnyRequest = hasDropdownSelection || hasActiveSearch;

  // Filtered schemes for Dropdown 1 & Dropdown 2 (independent or combined)
  const dropdownFilteredSchemes = useMemo(() => {
    if (!hasDropdownSelection) return [];
    return allSchemes.filter((s) => {
      if (selectedAmcSlug && s.amcSlug !== selectedAmcSlug) return false;
      if (selectedFundType && !(s.fundTypes || []).includes(selectedFundType)) return false;
      return true;
    });
  }, [allSchemes, hasDropdownSelection, selectedAmcSlug, selectedFundType]);

  const selectedAmcObj = selectedAmcSlug ? amcBySlug.get(selectedAmcSlug) : null;

  const handleAmcDropdownSelect = (slug) => {
    onChangeAmcSlug(slug);
    if (hasActiveSearch) onClearSubmittedSearch?.();
  };

  const handleFundTypeDropdownSelect = (ft) => {
    onChangeFundType(ft);
    if (hasActiveSearch) onClearSubmittedSearch?.();
  };

  const handleClearAll = () => {
    onChangeAmcSlug(null);
    onChangeFundType(null);
    onClearSubmittedSearch?.();
  };

  // Helper to render a long horizontal AMC bar
  const renderAmcHorizontalBar = (amc) => {
    if (!amc) return null;
    if (amc.canOpen) {
      const isExclOnly = amc.schemesWithInclGst === 0 && amc.schemesWithExclGst > 0;
      const isBoth = amc.schemesWithBoth > 0;
      return (
        <button
          key={`amc-bar-${amc.slug}`}
          type="button"
          onClick={() => onOpenAmc(amc.slug)}
          className="w-full terminal-card terminal-card-interactive rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left group cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/12 border border-[#D4AF37]/35 flex items-center justify-center shrink-0 text-[#D4AF37] group-hover:bg-[#D4AF37] group-hover:text-[#080808] transition-colors">
              <Building2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex flex-wrap items-center gap-2.5">
              <span className="text-sm sm:text-base font-bold text-[#F5E7BC] group-hover:text-[#D4AF37] transition-colors truncate">
                {amc.name}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#D4AF37]/12 text-[#D4AF37] border border-[#D4AF37]/30">
                AMC
              </span>
              <span className="text-xs text-[#9E9E9E] tabular-nums">
                {amc.hasSourceFile ? `${amc.totalSchemes} schemes` : 'Not in the current update'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            {!amc.hasSourceFile ? (
              <span className="px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest uppercase bg-[#1C1C1C] text-[#9A9A9A] border border-[#3A3A3A]">
                UNDEALT
              </span>
            ) : isBoth ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-emerald-500/12 text-emerald-300 border border-emerald-400/30">
                <CheckCircle2 className="w-3 h-3" />
                INCL. GST & EXCL. GST
              </span>
            ) : isExclOnly ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-sky-500/12 text-sky-300 border border-sky-400/30">
                <Tag className="w-3 h-3" />
                EXCL. GST ONLY
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider bg-emerald-500/12 text-emerald-300 border border-emerald-400/30">
                <CheckCircle2 className="w-3 h-3" />
                INCL. GST
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-[#D4AF37]/60 group-hover:text-[#D4AF37] group-hover:translate-x-0.5 transition-all" />
          </div>
        </button>
      );
    }

    // UNDEALT AMC horizontal bar (subdued / slightly blurred, non-navigable)
    return (
      <div
        key={`amc-bar-${amc.slug}`}
        aria-disabled="true"
        title="No brokerage file available for this AMC"
        className="w-full rounded-xl px-5 py-3.5 bg-[#101010]/70 border border-[#2A2A2A] flex items-center justify-between gap-3 opacity-55 select-none cursor-not-allowed"
      >
        <div className="flex items-center gap-3 min-w-0 blur-[0.35px]">
          <div className="w-8 h-8 rounded-lg bg-[#1A1A1A] border border-[#2E2E2E] flex items-center justify-center shrink-0 text-[#666666]">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex items-center gap-2.5">
            <span className="text-sm sm:text-base font-semibold text-[#9B9B9B] truncate">{amc.name}</span>
            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#1B1B1B] text-[#7D7D7D] border border-[#2E2E2E]">
              AMC
            </span>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest uppercase bg-[#1C1C1C] text-[#9A9A9A] border border-[#3A3A3A] shrink-0">
          <Lock className="w-2.5 h-2.5" />
          UNDEALT
        </span>
      </div>
    );
  };

  // Helper to render a long horizontal Mutual Fund scheme bar
  const renderSchemeHorizontalBar = (scheme) => {
    const columns = [
      { id: 'current', date: dataMonth, rates: scheme.rates },
      ...liveQuarters.map((q) => ({ id: q.id, date: q.date, rates: scheme.past?.[q.id] })),
    ];

    return (
      <button
        key={`scheme-bar-${scheme.amcSlug}-${scheme.normalizedScheme}`}
        type="button"
        onClick={() => onSelectScheme(scheme.amcSlug, scheme.normalizedScheme)}
        className="w-full terminal-card terminal-card-interactive rounded-xl px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-left group cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/50"
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#1B1B1B] border border-[#D4AF37]/25 flex items-center justify-center shrink-0 text-[#C9B374] group-hover:border-[#D4AF37] group-hover:text-[#D4AF37] transition-colors mt-0.5 sm:mt-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-semibold text-[#F5E7BC] group-hover:text-[#D4AF37] transition-colors truncate">
              {scheme.name}
            </div>
            <div className="text-xs text-[#A3A3A3] flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-0.5">
              <span className="uppercase tracking-wider text-[10px] font-bold text-[#D4AF37]/90">
                Mutual Fund
              </span>
              <span>•</span>
              <span className="text-[#E0CFA0] font-medium">{scheme.amcName}</span>
              {(scheme.category || (scheme.fundTypes && scheme.fundTypes[0])) && (
                <>
                  <span>•</span>
                  <span className="text-[#8E8E8E]">{scheme.category || scheme.fundTypes[0]}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0 self-end md:self-center">
          <div className="flex flex-wrap items-end justify-end gap-x-5 gap-y-2 text-xs font-mono tabular-nums">
            {columns.map((col) => (
              <div key={col.id}>
                {liveQuarters.length > 0 && (
                  <div className="text-[10px] text-center text-[#D4AF37] border-b border-[#D4AF37]/20 mb-1 pb-0.5">{col.date}</div>
                )}
                <div className="flex items-center gap-3">
                  <PeriodInfo rates={col.rates} />
                  <div className="text-right">
                    <div className="text-[9px] uppercase tracking-wider text-[#9E8336]">Incl. GST</div>
                    <div className={`font-bold ${col.rates?.gstStatus === 'UNDEALT' ? 'text-[#9A9A9A]' : 'text-[#F5E7BC]'}`}>
                      {col.rates?.rateInclGstDisplay || '—'}
                      {col.rates?.inclGstAssumed ? ' (ASSUMED)' : ''}
                    </div>
                  </div>
                  <div className="text-right border-l border-[#D4AF37]/15 pl-3">
                    <div className="text-[9px] uppercase tracking-wider text-sky-300/80">Excl. GST</div>
                    <div className={`font-semibold ${col.rates?.gstStatus === 'UNDEALT' ? 'text-[#9A9A9A]' : 'text-sky-300'}`}>{col.rates?.rateExclGstDisplay || '—'}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <ArrowUpRight className="w-4 h-4 text-[#D4AF37]/60 group-hover:text-[#D4AF37] group-hover:translate-x-0.5 transition-all" />
        </div>
      </button>
    );
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-7">
      {/* Main Header & Two Searchable Fuzzy Dropdowns */}
      <section className="terminal-card rounded-2xl p-6 sm:p-7 relative">
        {dataMonth && (
          <div className="mb-4 inline-flex flex-wrap items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#D4AF37]/12 border border-[#D4AF37]/35">
            <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F5E7BC]">
              Updated on: <strong className="text-[#D4AF37]">{dataMonth}</strong>
            </span>
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-center">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F5E7BC]">
              SELECT AN AMC OR A FUND TYPE
            </h2>
          </div>

          <div className="grid grid-cols-3 gap-3 shrink-0">
            <div className="bg-[#0B0B0B] border border-[#D4AF37]/25 rounded-xl px-4 py-2.5 text-center min-w-[96px]">
              <div className="text-[10px] uppercase tracking-wider text-[#9A9A9A] font-medium">Total AMCs</div>
              <div className="text-xl sm:text-2xl font-bold text-[#F5E7BC] tabular-nums mt-0.5">
                {counters.totalAmcs ?? 0}
              </div>
            </div>
            <div className="bg-[#0B0B0B] border border-[#D4AF37]/45 rounded-xl px-4 py-2.5 text-center min-w-[96px]">
              <div className="text-[10px] uppercase tracking-wider text-[#D4AF37] font-medium">Available Data</div>
              <div className="text-xl sm:text-2xl font-bold text-[#D4AF37] tabular-nums mt-0.5">
                {counters.availableAmcs ?? 0}
              </div>
            </div>
            <div className="bg-[#0B0B0B] border border-[#323232] rounded-xl px-4 py-2.5 text-center min-w-[96px]">
              <div className="text-[10px] uppercase tracking-wider text-[#7E7E7E] font-medium">UNDEALT</div>
              <div className="text-xl sm:text-2xl font-bold text-[#8E8E8E] tabular-nums mt-0.5">
                {counters.undealtAmcs ?? 0}
              </div>
            </div>
          </div>
        </div>

        {/* Two Prominent Fuzzy-Searchable Dropdowns */}
        <div className="mt-6 pt-5 border-t border-[#D4AF37]/15 grid grid-cols-1 md:grid-cols-2 gap-4">
          <SearchableFuzzyDropdown
            label="SELECT AMC"
            placeholder="Type or select an AMC (fuzzy search supported)..."
            options={amcDropdownOptions}
            selectedValue={selectedAmcSlug}
            onSelect={handleAmcDropdownSelect}
            icon={Building2}
            renderOptionMeta={(opt) =>
              opt.hasSourceFile ? (
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                  {opt.totalSchemes} funds
                </span>
              ) : (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#1C1C1C] text-[#9A9A9A] border border-[#3A3A3A]">
                  UNDEALT
                </span>
              )
            }
          />

          <SearchableFuzzyDropdown
            label="SELECT FUND TYPE"
            placeholder="Type or select a fund type (e.g. Flexi Cap, ELSS, Liquid)..."
            options={fundTypeDropdownOptions}
            selectedValue={selectedFundType}
            onSelect={handleFundTypeDropdownSelect}
            icon={Layers}
            renderOptionMeta={(opt) => (
              <span className="text-[10px] font-mono text-[#9E8336]">
                {opt.count} schemes
              </span>
            )}
          />
        </div>
      </section>

      {/* Data Display Pane — COMPLETELY BLANK BY DEFAULT until selection or Enter search */}
      {hasAnyRequest && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <div className="text-xs uppercase tracking-wider text-[#B89B49] font-semibold">
              {hasActiveSearch ? (
                <span>
                  Search Results for &ldquo;<strong className="text-[#F5E7BC]">{submittedSearch.query}</strong>&rdquo; ({submittedSearch.results.length})
                </span>
              ) : (
                <span>
                  Showing{' '}
                  <strong className="text-[#F5E7BC]">{dropdownFilteredSchemes.length}</strong>{' '}
                  matching fund{dropdownFilteredSchemes.length === 1 ? '' : 's'}
                  {selectedAmcObj ? ` • ${selectedAmcObj.name}` : ''}
                  {selectedFundType ? ` • ${selectedFundType}` : ''}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold text-[#D4AF37] bg-[#141414] border border-[#D4AF37]/30 hover:border-[#D4AF37] transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear Results
            </button>
          </div>

          {/* Case A: Master Search (Enter) Results as Long Horizontal Bars */}
          {hasActiveSearch && (
            <div className="space-y-3">
              {submittedSearch.results.length === 0 ? (
                <div className="terminal-card rounded-xl p-8 text-center text-sm text-[#A3A3A3] flex flex-col items-center gap-2">
                  <SearchX className="w-6 h-6 text-[#D4AF37]/60" />
                  <span>No matching AMCs or mutual fund schemes found for &ldquo;{submittedSearch.query}&rdquo;.</span>
                </div>
              ) : (
                submittedSearch.results.map((item) =>
                  item.type === 'AMC'
                    ? renderAmcHorizontalBar(amcBySlug.get(item.slug) || item)
                    : renderSchemeHorizontalBar(schemeById.get(item.id) || item)
                )
              )}
            </div>
          )}

          {/* Case B: Dropdown Selection Results as Long Horizontal Bars */}
          {!hasActiveSearch && hasDropdownSelection && (
            <div className="space-y-3">
              {selectedAmcObj && renderAmcHorizontalBar(selectedAmcObj)}

              {selectedAmcObj && !selectedAmcObj.canOpen ? (
                <div className="terminal-card rounded-xl p-6 text-center text-sm text-[#A3A3A3]">
                  No brokerage records exist for <strong className="text-[#D4AF37]">{selectedAmcObj.name}</strong> (marked UNDEALT).
                </div>
              ) : dropdownFilteredSchemes.length === 0 ? (
                <div className="terminal-card rounded-xl p-8 text-center text-sm text-[#A3A3A3] flex flex-col items-center gap-2">
                  <SearchX className="w-6 h-6 text-[#D4AF37]/60" />
                  <span>No matching mutual fund schemes were found for the selected criteria.</span>
                </div>
              ) : (
                dropdownFilteredSchemes.map((scheme) => renderSchemeHorizontalBar(scheme))
              )}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
