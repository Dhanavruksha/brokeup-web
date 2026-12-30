import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Clock,
  Download,
  Filter,
  Info,
  Layers,
  Search,
  ArrowUpDown,
  AlertTriangle,
  FileSpreadsheet,
} from 'lucide-react';
import PeriodInfo from './PeriodInfo.jsx';

const GST_BADGES = {
  BOTH: { text: 'Incl + Excl', title: 'File gives both INCL. GST and EXCL. GST', tone: 'text-emerald-300 border-emerald-400/30' },
  INCL_ONLY: { text: 'Incl', title: 'File gives INCL. GST only', tone: 'text-emerald-300 border-emerald-400/30' },
  EXCL_ONLY: { text: 'Excl', title: 'File gives EXCL. GST only', tone: 'text-sky-300 border-sky-400/30' },
  ASSUMED_INCL: { text: 'Assumed', title: 'File does not say, so INCL. GST is assumed', tone: 'text-amber-300 border-amber-400/30' },
};

function renderGstStatusBadge(rec) {
  const badge = GST_BADGES[rec?.gstStatus];
  if (!badge) return null;
  return (
    <span title={badge.title} className={`inline-block px-1 rounded border text-[9px] font-semibold whitespace-nowrap ${badge.tone}`}>
      {badge.text}
    </span>
  );
}

export default function AmcDetailPage({
  amcData,
  loading,
  highlightScheme,
  onClearHighlight,
  onBackHome,
  updatedOn,
  isAdmin,
}) {
  const [schemeFilter, setSchemeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('alpha-asc');
  const [expandedScheme, setExpandedScheme] = useState(null);
  const rowRefs = useRef({});

  const amc = amcData?.amc;
  const schemes = amcData?.schemes || [];
  const liveQuarters = amcData?.liveQuarters || [];

  useEffect(() => {
    if (!amc) return;
    setSchemeFilter('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
    setExpandedScheme(null);
  }, [amc?.slug]);

  useEffect(() => {
    if (!highlightScheme || schemes.length === 0) return;
    setSchemeFilter('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');

    const timer = setTimeout(() => {
      const el = rowRefs.current[highlightScheme];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setExpandedScheme(highlightScheme);
      }
    }, 150);

    const clearTimer = setTimeout(() => {
      onClearHighlight?.();
    }, 5500);

    return () => {
      clearTimeout(timer);
      clearTimeout(clearTimer);
    };
  }, [highlightScheme, schemes.length]);

  const categories = useMemo(() => {
    const set = new Set();
    for (const s of schemes) {
      if (s.category) set.add(s.category);
    }
    return Array.from(set).sort();
  }, [schemes]);

  const filteredAndSorted = useMemo(() => {
    const q = schemeFilter.trim().toLowerCase();

    let list = schemes.filter((s) => {
      if (q && !s.schemeName.toLowerCase().includes(q) && !(s.category || '').toLowerCase().includes(q)) {
        return false;
      }
      if (categoryFilter !== 'ALL' && s.category !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'BOTH' && s.rates.gstStatus !== 'BOTH') return false;
        if (statusFilter === 'INCL' && s.rates.rateInclGst === null) return false;
        if (statusFilter === 'EXCL_ONLY' && s.rates.gstStatus !== 'EXCL_ONLY') return false;
        if (statusFilter === 'ASSUMED' && s.rates.gstStatus !== 'ASSUMED_INCL') return false;
      }
      return true;
    });

    const getSortRate = (s) => s.rates.rateInclGst ?? s.rates.rateExclGst ?? null;

    list.sort((a, b) => {
      if (sortBy === 'alpha-desc') return b.schemeName.localeCompare(a.schemeName);
      if (sortBy === 'rate-desc') {
        const ra = getSortRate(a);
        const rb = getSortRate(b);
        if (ra === null && rb === null) return a.schemeName.localeCompare(b.schemeName);
        if (ra === null) return 1;
        if (rb === null) return -1;
        return rb - ra;
      }
      if (sortBy === 'rate-asc') {
        const ra = getSortRate(a);
        const rb = getSortRate(b);
        if (ra === null && rb === null) return a.schemeName.localeCompare(b.schemeName);
        if (ra === null) return 1;
        if (rb === null) return -1;
        return ra - rb;
      }
      return a.schemeName.localeCompare(b.schemeName);
    });

    return list;
  }, [schemes, schemeFilter, categoryFilter, statusFilter, sortBy]);

  const handleExportExcel = () => {
    if (!amc) return;
    const params = new URLSearchParams({
      q: schemeFilter,
      sort: sortBy,
    });
    window.location.href = `/api/amcs/${encodeURIComponent(amc.slug)}/export?${params.toString()}`;
  };

  const renderInclCell = (rec) => {
    if (rec?.gstStatus === 'UNDEALT') return <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A9A9A]">UNDEALT</span>;
    if (!rec || !rec.rateInclGstDisplay || rec.rateInclGstDisplay === '—') {
      return <span className="font-mono text-[#6E6E6E]">—</span>;
    }
    return (
      <div className="inline-flex flex-col items-end">
        <span className="font-mono font-bold text-sm text-[#F5E7BC] tabular-nums">
          {rec.rateInclGstDisplay}
        </span>
        {rec.inclGstAssumed && (
          <span className="text-[9px] uppercase tracking-wider font-semibold text-amber-300">
            INCL. GST (ASSUMED)
          </span>
        )}
      </div>
    );
  };

  const renderExclCell = (rec) => {
    if (rec?.gstStatus === 'UNDEALT') return <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A9A9A]">UNDEALT</span>;
    if (!rec || !rec.rateExclGstDisplay || rec.rateExclGstDisplay === '—') {
      return <span className="font-mono text-[#6E6E6E]">—</span>;
    }
    return (
      <span className="font-mono font-semibold text-sm text-sky-300 tabular-nums">
        {rec.rateExclGstDisplay}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center text-[#A3A3A3]">
        Loading AMC brokerage database...
      </div>
    );
  }

  if (!amcData || !amc) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <p className="text-[#A3A3A3]">{amcData?.undealt
            ? 'This AMC is UNDEALT: it has no brokerage rates in the current update.'
            : 'Unable to load AMC brokerage database.'}</p>
        <button
          type="button"
          onClick={onBackHome}
          className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#080808] font-semibold text-sm"
        >
          Back to Homepage
        </button>
      </div>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Top Navigation & AMC Summary Header */}
      <section className="terminal-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D4AF37] hover:text-[#F5E7BC] transition-colors w-fit"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to AMC Directory
          </button>

        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pt-2 border-t border-[#D4AF37]/15">
          <div className="space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#F5E7BC] tracking-tight">
              {amc.name}
            </h2>
            <p className="text-xs text-[#A3A3A3] flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>
                Source File(s):{' '}
                <strong className="text-[#D4AF37]">
                  {(amcData.files || []).map((f) => f.filename).join(', ') || 'UNDEALT in the current update'}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#D4AF37]/75" />
                Updated on: <strong className="text-[#E5E5E5]">{updatedOn || '—'}</strong>
              </span>
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 shrink-0">
            <div className="bg-[#0B0B0B] border border-[#D4AF37]/25 rounded-xl px-3 py-2.5 text-center">
              <div className="text-[10px] uppercase tracking-wider text-[#9A9A9A]">Schemes</div>
              <div className="text-xl font-bold text-[#F5E7BC] tabular-nums">{amc.totalSchemes}</div>
            </div>
            <div className="bg-[#0B0B0B] border border-emerald-400/30 rounded-xl px-3 py-2.5 text-center">
              <div className="text-[10px] uppercase tracking-wider text-emerald-300">Incl. GST</div>
              <div className="text-xl font-bold text-emerald-300 tabular-nums">{amc.schemesWithInclGst}</div>
            </div>
            <div className="bg-[#0B0B0B] border border-sky-400/30 rounded-xl px-3 py-2.5 text-center">
              <div className="text-[10px] uppercase tracking-wider text-sky-300">Excl. GST</div>
              <div className="text-xl font-bold text-sky-300 tabular-nums">{amc.schemesWithExclGst}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Toolbar: Filters, Sorting, Excel Export */}
      <section className="terminal-card rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#D4AF37]/70 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={schemeFilter}
              onChange={(e) => setSchemeFilter(e.target.value)}
              placeholder="Filter schemes by name..."
              className="w-full bg-[#0B0B0B] text-[#F5E7BC] placeholder-[#7A7052] text-xs pl-8 pr-3 py-2 rounded-lg border border-[#D4AF37]/25 focus:border-[#D4AF37] focus:outline-none"
            />
          </div>

          {categories.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#9E8336]" />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="bg-[#0B0B0B] text-[#E5E5E5] text-xs px-2.5 py-2 rounded-lg border border-[#D4AF37]/25 focus:border-[#D4AF37] focus:outline-none"
              >
                <option value="ALL">All Categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#0B0B0B] text-[#E5E5E5] text-xs px-2.5 py-2 rounded-lg border border-[#D4AF37]/25 focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="ALL">All GST Labels</option>
            <option value="BOTH">INCL. GST & EXCL. GST</option>
            <option value="INCL">Has INCL. GST</option>
            <option value="EXCL_ONLY">EXCL. GST Only</option>
            <option value="ASSUMED">INCL. GST (ASSUMED)</option>
          </select>

          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#9E8336]" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-[#0B0B0B] text-[#E5E5E5] text-xs px-2.5 py-2 rounded-lg border border-[#D4AF37]/25 focus:border-[#D4AF37] focus:outline-none"
            >
              <option value="alpha-asc">Alphabetical (A → Z)</option>
              <option value="alpha-desc">Alphabetical (Z → A)</option>
              <option value="rate-desc">Highest to Lowest Brokerage</option>
              <option value="rate-asc">Lowest to Highest Brokerage</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#080808] hover:bg-[#E7C75D] transition-colors flex items-center gap-1.5 shadow-sm shadow-[#D4AF37]/20 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel (.xlsx)
          </button>
        </div>
      </section>

      {/* Brokerage Table */}
      <section className="terminal-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-[#D4AF37]/15 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A3A3A3] bg-[#101010]">
          <span className="flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-[#D4AF37]" />
            Showing <strong className="text-[#F5E7BC] tabular-nums">{filteredAndSorted.length}</strong> of{' '}
            <strong className="text-[#F5E7BC] tabular-nums">{schemes.length}</strong> schemes
          </span>
          <span className="text-[11px] text-[#9E8336] font-medium">
            Exact source values only • Zero GST calculations or derived rates
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#D4AF37]/25 bg-[#0D0D0D] text-[11px] uppercase tracking-wider text-[#B89B49]">
                <th className="py-3.5 px-4 font-semibold">Mutual Fund Scheme</th>
                <th className="py-3.5 px-3 font-semibold hidden md:table-cell">Category</th>

                {[{ id: 'current', date: updatedOn }, ...liveQuarters].map((q) => (
                  <React.Fragment key={q.id}>
                    <th className="py-3.5 px-4 font-semibold text-right bg-[#D4AF37]/12 text-[#F5E7BC] border-l border-[#D4AF37]/25">
                      {liveQuarters.length > 0 && <span className="block text-[10px] text-[#D4AF37] whitespace-nowrap">{q.date}</span>}
                      Incl. GST
                    </th>
                    <th className="py-3.5 px-4 font-semibold text-right bg-sky-500/[0.07] text-sky-300 border-l border-[#D4AF37]/15">
                      {liveQuarters.length > 0 && <span className="block text-[10px] text-[#D4AF37] whitespace-nowrap">{q.date}</span>}
                      Excl. GST
                    </th>
                  </React.Fragment>
                ))}
                {isAdmin && (
                  <th className="py-3.5 px-1.5 w-20 text-[9px] font-semibold tracking-normal text-center hidden lg:table-cell border-l border-[#D4AF37]/10">
                    Classification
                  </th>
                )}

                <th className="py-3.5 px-3 font-semibold text-center w-14">Details</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#D4AF37]/10 text-sm">
              {filteredAndSorted.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-[#A3A3A3]">
                    No mutual fund schemes match the active filters.
                  </td>
                </tr>
              ) : (
                filteredAndSorted.map((scheme) => {
                  const isHighlighted = highlightScheme === scheme.normalizedScheme;
                  const isExpanded = expandedScheme === scheme.normalizedScheme;

                  return (
                    <React.Fragment key={scheme.normalizedScheme}>
                      <tr
                        ref={(el) => {
                          rowRefs.current[scheme.normalizedScheme] = el;
                        }}
                        className={`transition-colors hover:bg-[#D4AF37]/6 ${
                          isHighlighted ? 'scheme-highlight-row' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-medium text-[#F2E4B7]">
                          <div className="flex items-center gap-2">
                            <span>{scheme.schemeName}</span>
                            {(scheme.hasConflict || scheme.needsVerification) && (
                              <AlertTriangle
                                className="w-3.5 h-3.5 text-amber-400 shrink-0"
                                title="Flagged for verification or conflict"
                              />
                            )}
                          </div>
                          {scheme.category && (
                            <div className="text-[11px] text-[#8A8A8A] md:hidden mt-0.5">{scheme.category}</div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-xs text-[#A3A3A3] hidden md:table-cell">
                          {scheme.category || '—'}
                        </td>

                        {[{ id: 'current', rates: scheme.rates }, ...liveQuarters.map((q) => ({ id: q.id, rates: scheme.past[q.id] }))].map((q) => (
                          <React.Fragment key={q.id}>
                            <td className="py-3 px-4 text-right bg-[#D4AF37]/[0.05] border-l border-[#D4AF37]/20">
                              <PeriodInfo rates={q.rates} />
                              {renderInclCell(q.rates)}
                            </td>
                            <td className="py-3 px-4 text-right bg-sky-500/[0.03] border-l border-[#D4AF37]/15">
                              {renderExclCell(q.rates)}
                            </td>
                          </React.Fragment>
                        ))}
                        {isAdmin && (
                          <td className="py-3 px-1.5 w-20 text-center hidden lg:table-cell border-l border-[#D4AF37]/10">
                            {renderGstStatusBadge(scheme.rates)}
                          </td>
                        )}

                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => setExpandedScheme(isExpanded ? null : scheme.normalizedScheme)}
                            className={`p-1.5 rounded-md border transition-colors ${
                              isExpanded
                                ? 'bg-[#D4AF37] text-[#080808] border-[#D4AF37]'
                                : 'bg-[#121212] text-[#D4AF37]/75 border-[#D4AF37]/25 hover:border-[#D4AF37]'
                            }`}
                            title="View source provenance & tenure breakdown"
                          >
                            <Info className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#0B0B0B] border-b border-[#D4AF37]/20">
                          <td colSpan={14} className="px-5 py-4">
                            <div className="text-xs">
                              {[scheme.rates].map((rec) => {
                                if (rec.gstStatus === 'UNDEALT') {
                                  return <p key="undealt" className="text-[#A3A3A3]">UNDEALT: this fund is not in the current update ({updatedOn}).</p>;
                                }
                                const allTenures = Array.from(
                                  new Set([
                                    ...Object.keys(rec.tenureRates || {}),
                                    ...Object.keys(rec.tenureExclRates || {}),
                                  ])
                                );
                                return (
                                  <div
                                    key="current"
                                    className="rounded-lg bg-[#131313] border border-[#D4AF37]/20 p-3.5 space-y-2.5"
                                  >
                                    <div className="flex items-center justify-between border-b border-[#D4AF37]/15 pb-2">
                                      <span className="font-bold text-[#D4AF37] flex items-center gap-1.5">
                                        <FileSpreadsheet className="w-3.5 h-3.5" />
                                        Source Details
                                      </span>
                                      <span className="text-[#9E9E9E]">{rec.effectivePeriod}</span>
                                    </div>
                                    <div className="space-y-1 text-[#B8B8B8]">
                                      <div className="flex flex-wrap items-center gap-4">
                                        <span>
                                          <span className="text-[#888888]">Incl. GST:</span>{' '}
                                          <strong className="text-[#F5E7BC] font-mono">
                                            {rec.rateInclGstDisplay}
                                            {rec.inclGstAssumed ? ' (ASSUMED)' : ''}
                                          </strong>
                                        </span>
                                        <span>
                                          <span className="text-[#888888]">Excl. GST:</span>{' '}
                                          <strong className="text-sky-300 font-mono">{rec.rateExclGstDisplay}</strong>
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[#888888]">Source File:</span>{' '}
                                        <span className="text-[#E2D2A0]">{rec.sourceFilename}</span> ({rec.sourceLocation})
                                      </div>
                                      {rec.gstReason && (
                                        <div className="text-[#A8A8A8]">{rec.gstReason}</div>
                                      )}
                                      {rec.notes && (
                                        <div className="text-[#D4AF37]/90">
                                          <span className="text-[#888888]">Notes:</span> {rec.notes}
                                        </div>
                                      )}
                                      {allTenures.length > 0 && (
                                        <div className="pt-1.5 space-y-1">
                                          <div className="text-[10px] uppercase tracking-wider text-[#9E8336] font-semibold">
                                            Tenure Breakdown (Incl. GST / Excl. GST)
                                          </div>
                                          <div className="flex flex-wrap gap-2">
                                            {allTenures.map((k) => (
                                              <span
                                                key={k}
                                                className="px-2 py-1 rounded bg-[#0A0A0A] border border-[#D4AF37]/20 font-mono text-[11px]"
                                              >
                                                <span className="text-[#9A9A9A]">{k}:</span>{' '}
                                                <span className="text-[#F5E7BC]">
                                                  {rec.tenureRates?.[k] || '—'}
                                                </span>
                                                <span className="text-[#666666] mx-1">/</span>
                                                <span className="text-sky-300">
                                                  {rec.tenureExclRates?.[k] || '—'}
                                                </span>
                                              </span>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
