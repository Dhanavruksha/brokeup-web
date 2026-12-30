import React, { useState, useMemo, useRef, useEffect } from 'react';
import Fuse from 'fuse.js';
import { Search, Building2, Layers, Lock, ArrowUpRight, X, CornerDownLeft } from 'lucide-react';

export default function FuzzySearchBar({
  searchIndex,
  onSelectAmc,
  onSelectScheme,
  onSubmitSearch,
}) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const combinedEntries = useMemo(() => {
    if (!searchIndex) return [];
    const amcs = (searchIndex.amcs || []).map((a) => ({
      ...a,
      searchText: `${a.name} ${a.shortName} ${a.aliases || ''}`,
    }));
    const schemes = (searchIndex.schemes || []).map((s) => ({
      ...s,
      searchText: `${s.name} ${s.amcShortName} ${s.category || ''} ${(s.fundTypes || []).join(' ')}`,
    }));
    return [...amcs, ...schemes];
  }, [searchIndex]);

  const fuse = useMemo(() => {
    return new Fuse(combinedEntries, {
      keys: [
        { name: 'name', weight: 0.55 },
        { name: 'shortName', weight: 0.25 },
        { name: 'aliases', weight: 0.15 },
        { name: 'amcShortName', weight: 0.15 },
        { name: 'fundTypes', weight: 0.1 },
        { name: 'category', weight: 0.05 },
      ],
      threshold: 0.42,
      distance: 120,
      minMatchCharLength: 1,
      includeScore: true,
      ignoreLocation: true,
    });
  }, [combinedEntries]);

  const allRankedMatches = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    return fuse
      .search(q, { limit: 150 })
      .map((r) => ({ ...r.item, score: r.score ?? 0 }));
  }, [fuse, query]);

  const suggestions = useMemo(() => allRankedMatches.slice(0, 12), [allRankedMatches]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function handleSelect(item) {
    if (!item) return;
    if (item.type === 'AMC') {
      if (!item.canOpen) return;
      setIsOpen(false);
      setQuery('');
      onSelectAmc(item.slug);
    } else {
      setIsOpen(false);
      setQuery('');
      onSelectScheme(item.amcSlug, item.normalizedScheme, item.name);
    }
  }

  function submitFullSearchToPane() {
    const q = query.trim();
    if (!q) return;
    setIsOpen(false);
    onSubmitSearch?.(q, allRankedMatches);
  }

  function handleKeyDown(e) {
    if (!isOpen && suggestions.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsOpen(true);
      setActiveIndex(0);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (suggestions.length ? (prev + 1) % suggestions.length : -1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        suggestions.length ? (prev <= 0 ? suggestions.length - 1 : prev - 1) : -1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (isOpen && activeIndex >= 0 && suggestions[activeIndex]) {
        handleSelect(suggestions[activeIndex]);
      } else {
        submitFullSearchToPane();
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      inputRef.current?.blur();
    }
  }

  return (
    <div ref={containerRef} className="relative w-full sm:w-88 md:w-96 z-50">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#D4AF37]/75 absolute left-3.5 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => {
            if (query.trim()) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search AMCs or schemes (Enter for full list)..."
          aria-label="Master search AMCs and mutual fund schemes"
          className="w-full bg-[#141414] text-[#F4E7BC] placeholder-[#8A7D56] text-sm pl-10 pr-9 py-2.5 rounded-lg border border-[#D4AF37]/30 focus:border-[#D4AF37] focus:outline-none focus:ring-1 focus:ring-[#D4AF37]/40 transition-all"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setIsOpen(false);
              inputRef.current?.focus();
            }}
            className="absolute right-2.5 p-1 text-[#A3A3A3] hover:text-[#D4AF37] transition-colors"
            title="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {isOpen && query.trim().length > 0 && (
        <div className="absolute right-0 mt-2 w-full sm:w-[440px] max-h-[440px] overflow-y-auto rounded-xl bg-[#111111] border border-[#D4AF37]/35 shadow-2xl shadow-black/90 backdrop-blur-md">
          <div className="px-3.5 py-2 border-b border-[#D4AF37]/15 flex items-center justify-between text-[11px] uppercase tracking-wider text-[#9E8336]">
            <span>Live Fuzzy Suggestions</span>
            <span>{allRankedMatches.length} match{allRankedMatches.length === 1 ? '' : 'es'}</span>
          </div>

          {suggestions.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-[#A3A3A3]">
              No matching AMCs or mutual fund schemes found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#D4AF37]/10">
                {suggestions.map((item, idx) => {
                  const isActive = idx === activeIndex;
                  const isUndealt = item.type === 'AMC' && !item.canOpen;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        disabled={isUndealt}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => handleSelect(item)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-3 transition-colors ${
                          isUndealt
                            ? 'opacity-55 cursor-not-allowed bg-[#0C0C0C]'
                            : isActive
                              ? 'bg-[#D4AF37]/14'
                              : 'hover:bg-[#D4AF37]/8'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className={`mt-0.5 p-1.5 rounded-md border ${
                            item.type === 'AMC'
                              ? 'bg-[#D4AF37]/10 border-[#D4AF37]/30 text-[#D4AF37]'
                              : 'bg-[#1D1D1D] border-[#D4AF37]/20 text-[#C9B374]'
                          }`}>
                            {item.type === 'AMC' ? (
                              <Building2 className="w-3.5 h-3.5" />
                            ) : (
                              <Layers className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-[#F5E7BC] truncate">
                              {item.name}
                            </div>
                            <div className="text-xs text-[#A3A3A3] flex items-center gap-2 mt-0.5">
                              <span className="uppercase tracking-wider text-[10px] font-semibold text-[#D4AF37]/85">
                                {item.type === 'AMC' ? 'AMC' : 'Mutual Fund'}
                              </span>
                              {item.type === 'SCHEME' && (
                                <>
                                  <span>•</span>
                                  <span className="truncate">{item.amcShortName}</span>
                                </>
                              )}
                              {item.category && (
                                <>
                                  <span>•</span>
                                  <span className="truncate text-[#8C8C8C]">{item.category}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 mt-1">
                          {isUndealt ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider uppercase bg-[#1C1C1C] text-[#9A9A9A] border border-[#3A3A3A]">
                              <Lock className="w-2.5 h-2.5" /> UNDEALT
                            </span>
                          ) : (
                            <ArrowUpRight className="w-4 h-4 text-[#D4AF37]/70" />
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <button
                type="button"
                onClick={submitFullSearchToPane}
                className="w-full px-3.5 py-2.5 border-t border-[#D4AF37]/25 bg-[#161616] hover:bg-[#D4AF37]/15 text-xs font-semibold text-[#D4AF37] flex items-center justify-between transition-colors cursor-pointer"
              >
                <span>Show all {allRankedMatches.length} matching results in main view</span>
                <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-[#9E8336]">
                  <CornerDownLeft className="w-3 h-3" /> Enter
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
