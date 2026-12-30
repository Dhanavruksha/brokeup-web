import React, { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, Building2, Calendar, Eye, EyeOff, Layers } from 'lucide-react';
import SearchableFuzzyDropdown from './SearchableFuzzyDropdown.jsx';
import PeriodInfo from './PeriodInfo.jsx';

function RateCell({ rates, kind }) {
  if (!rates) return <span className="font-mono text-[11px] font-bold tracking-wider text-[#9A9A9A]">UNDEALT</span>;
  const value = kind === 'incl' ? rates?.rateInclGstDisplay : rates?.rateExclGstDisplay;
  if (!value || value === '—') return <span className="font-mono text-[#6E6E6E]">—</span>;
  return (
    <span className={`font-mono tabular-nums ${kind === 'incl' ? 'font-bold text-[#F5E7BC]' : 'font-semibold text-sky-300'}`}>
      {value}
      {kind === 'incl' && rates.inclGstAssumed && (
        <span className="block text-[9px] uppercase tracking-wider font-semibold text-amber-300">Assumed</span>
      )}
    </span>
  );
}

/** Difference on the same GST basis only: an incl. rate is never compared with an excl. rate. */
function getChange(current, past) {
  const isNumber = (v) => typeof v === 'number';
  for (const [key, basis] of [['rateInclGst', 'incl.'], ['rateExclGst', 'excl.']]) {
    if (isNumber(current?.[key]) && isNumber(past?.[key])) {
      const diff = Number((current[key] - past[key]).toFixed(4));
      return { diff, text: `${diff > 0 ? '+' : ''}${diff} pp`, basis };
    }
  }
  return null;
}

/**
 * Admin only. Shows the current update, with one earlier quarterly update beside it.
 */
export default function HistoryPage({ directory, searchIndex, onRefreshAll, onBack }) {
  const [quarters, setQuarters] = useState(null);
  const [quarterId, setQuarterId] = useState('');
  const [past, setPast] = useState(null);
  const [loadingPast, setLoadingPast] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [amcSlug, setAmcSlug] = useState(null);
  const [fundType, setFundType] = useState(null);

  const currentDate = directory?.meta?.dataMonth || '';
  const selected = (quarters || []).find((q) => String(q.id) === quarterId) || null;
  const liveQuarters = (quarters || []).filter((q) => q.live);

  useEffect(() => {
    fetch('/api/history')
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setQuarters(data.quarters);
      })
      .catch(() => setError('Could not load the earlier updates. Please refresh the page.'));
  }, []);

  useEffect(() => {
    setPast(null);
    if (!quarterId) return undefined;
    let active = true;
    setLoadingPast(true);
    setError('');
    fetch(`/api/history/${quarterId}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (active) setPast(data);
      })
      .catch(() => {
        if (active) setError('Could not load that update. Please try again.');
      })
      .finally(() => {
        if (active) setLoadingPast(false);
      });
    return () => {
      active = false;
    };
  }, [quarterId]);

  const toggleLive = async (quarter) => {
    setSavingId(quarter.id);
    setError('');
    try {
      const res = await fetch(`/api/history/${quarter.id}/live`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ live: !quarter.live }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not change the main page.');
      setQuarters(data.quarters);
      await onRefreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  };

  // Every scheme found in the current update, the selected update, or both
  const rows = useMemo(() => {
    const map = new Map();
    for (const s of searchIndex?.schemes || []) if (s.rates.gstStatus !== 'UNDEALT') map.set(s.id, { ...s, current: s.rates, pastRates: null });
    for (const s of past?.schemes || []) {
      const row = map.get(s.id);
      if (row) row.pastRates = s.rates;
      else map.set(s.id, { ...s, current: null, pastRates: s.rates });
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [searchIndex, past]);

  const amcOptions = useMemo(() => {
    const counts = new Map();
    for (const r of rows) counts.set(r.amcSlug, (counts.get(r.amcSlug) || 0) + 1);
    return (directory?.amcs || [])
      .map((a) => ({
        value: a.slug,
        label: a.name,
        shortName: a.shortName,
        aliases: (a.aliases || []).join(' '),
        count: counts.get(a.slug) || 0,
        undealtNow: !a.hasSourceFile,
      }))
      .sort((a, b) => (b.count > 0) - (a.count > 0) || a.label.localeCompare(b.label));
  }, [directory, rows]);

  const fundTypeOptions = useMemo(() => {
    const counts = new Map();
    for (const r of rows) for (const t of r.fundTypes || []) counts.set(t, (counts.get(t) || 0) + 1);
    return Array.from(counts, ([name, count]) => ({ value: name, label: name, count })).sort((a, b) => b.count - a.count);
  }, [rows]);

  const visible = rows.filter(
    (r) => (!amcSlug || r.amcSlug === amcSlug) && (!fundType || (r.fundTypes || []).includes(fundType))
  );
  const hasSelection = Boolean(amcSlug || fundType);
  const undealtNow = new Set((directory?.amcs || []).filter((a) => !a.hasSourceFile).map((a) => a.slug));

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      <section className="terminal-card rounded-2xl p-6 sm:p-7 relative space-y-5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D4AF37] hover:text-[#F5E7BC] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Data Management
        </button>

        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F5E7BC]">HISTORICAL DATA</h2>
          <p className="mt-2 text-sm text-[#A3A3A3]">
            {selected ? (
              <>
                Comparing the current update (<strong className="text-[#D4AF37]">{currentDate}</strong>) with the update of{' '}
                <strong className="text-sky-300">{selected.date}</strong>
              </>
            ) : (
              <>
                Showing the current update (<strong className="text-[#D4AF37]">{currentDate}</strong>). Choose an earlier update to compare.
              </>
            )}
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="history-date" className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#B89B49] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            Compare with earlier update
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <select
              id="history-date"
              value={quarterId}
              onChange={(e) => setQuarterId(e.target.value)}
              disabled={!quarters || quarters.length === 0}
              className="min-w-[260px] bg-[#0B0B0B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl px-3.5 py-2.5 text-sm text-[#F5E7BC] focus:outline-none disabled:opacity-55"
            >
              <option value="">{quarters && quarters.length === 0 ? 'No earlier updates yet' : 'Choose a date'}</option>
              {(quarters || []).map((q) => (
                <option key={q.id} value={q.id}>
                  {q.date}{q.live ? ' (live on main page)' : ''}
                </option>
              ))}
            </select>

            {selected && (
              <button
                type="button"
                onClick={() => toggleLive(selected)}
                disabled={savingId !== null}
                className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                  selected.live
                    ? 'bg-[#141414] border border-rose-400/40 text-rose-300 hover:bg-rose-500/10'
                    : 'bg-[#D4AF37] text-[#080808] hover:bg-[#E7C75D]'
                }`}
              >
                {selected.live ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                {savingId === selected.id ? 'Saving...' : selected.live ? 'Remove from main page' : 'Go live'}
              </button>
            )}
          </div>

          {quarters && quarters.length === 0 && (
            <p className="text-xs text-[#9E9E9E]">
              The current data will appear here after the next new quarter is published.
            </p>
          )}
          {selected && !selected.live && (
            <p className="text-xs text-[#9E9E9E]">
              Go live adds a {selected.date} column to the main page for the admin and all users.
            </p>
          )}
          {liveQuarters.length > 0 && (
            <p className="text-xs text-emerald-300">
              Everyone can see on the main page: {liveQuarters.map((q) => q.date).join(', ')}
            </p>
          )}
          {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        </div>

        <div className="pt-5 border-t border-[#D4AF37]/15 grid grid-cols-1 md:grid-cols-2 gap-4">
          <SearchableFuzzyDropdown
            label="SELECT AMC"
            placeholder="Type or select an AMC..."
            options={amcOptions}
            selectedValue={amcSlug}
            onSelect={setAmcSlug}
            icon={Building2}
            renderOptionMeta={(opt) => (
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9E9E9E]">
                {opt.count > 0 ? `${opt.count} funds${opt.undealtNow ? ' • undealt now' : ''}` : 'UNDEALT'}
              </span>
            )}
          />
          <SearchableFuzzyDropdown
            label="SELECT FUND TYPE"
            placeholder="Type or select a fund type..."
            options={fundTypeOptions}
            selectedValue={fundType}
            onSelect={setFundType}
            icon={Layers}
            renderOptionMeta={(opt) => <span className="text-[10px] font-mono text-[#9E8336]">{opt.count} schemes</span>}
          />
        </div>
      </section>

      {hasSelection && (
        <section className="terminal-card rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[#D4AF37]/15 text-xs text-[#A3A3A3] bg-[#101010]">
            {loadingPast ? 'Loading the earlier update...' : (
              <>Showing <strong className="text-[#F5E7BC] tabular-nums">{visible.length}</strong> scheme{visible.length === 1 ? '' : 's'}</>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0D0D0D] text-[11px] uppercase tracking-wider text-[#B89B49]">
                <tr>
                  <th rowSpan={2} className="py-3 px-4 font-semibold align-bottom">Mutual Fund Scheme</th>
                  <th colSpan={2} className="py-2 px-3 text-center font-semibold text-[#F0D278] bg-[#D4AF37]/10 border-l border-[#D4AF37]/20">
                    Current: {currentDate}
                  </th>
                  {past && (
                    <>
                      <th colSpan={2} className="py-2 px-3 text-center font-semibold text-sky-300 bg-sky-500/[0.07] border-l border-[#D4AF37]/20">
                        {past.date}
                      </th>
                      <th rowSpan={2} className="py-3 px-3 text-right font-semibold align-bottom border-l border-[#D4AF37]/20">Change</th>
                    </>
                  )}
                </tr>
                <tr className="border-b border-[#D4AF37]/25">
                  {(past ? ['current', 'past'] : ['current']).map((k) => (
                    <React.Fragment key={k}>
                      <th className="py-2 px-3 text-right font-semibold border-l border-[#D4AF37]/20">Incl. GST</th>
                      <th className="py-2 px-3 text-right font-semibold">Excl. GST</th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4AF37]/10">
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#A3A3A3]">No schemes found for this selection.</td>
                  </tr>
                )}
                {visible.map((r) => {
                  const change = past ? getChange(r.current, r.pastRates) : null;
                  return (
                    <tr key={r.id} className="hover:bg-[#D4AF37]/5">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#F2E4B7]">{r.name}</div>
                        <div className="text-[11px] text-[#8E8E8E]">
                          {r.amcName}
                          {!r.current && (undealtNow.has(r.amcSlug) ? ' • AMC is undealt now' : ' • Not in the current update')}
                          {past && !r.pastRates && ` • Not in the ${past.date} update`}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right border-l border-[#D4AF37]/15"><PeriodInfo rates={r.current} /><RateCell rates={r.current} kind="incl" /></td>
                      <td className="py-3 px-3 text-right"><RateCell rates={r.current} kind="excl" /></td>
                      {past && (
                        <>
                          <td className="py-3 px-3 text-right border-l border-[#D4AF37]/15"><PeriodInfo rates={r.pastRates} /><RateCell rates={r.pastRates} kind="incl" /></td>
                          <td className="py-3 px-3 text-right"><RateCell rates={r.pastRates} kind="excl" /></td>
                          <td className="py-3 px-3 text-right border-l border-[#D4AF37]/15 font-mono text-xs tabular-nums whitespace-nowrap">
                            {!change ? (
                              <span className="text-[#6E6E6E]">—</span>
                            ) : (
                              <span className={change.diff > 0 ? 'text-emerald-400' : change.diff < 0 ? 'text-rose-400' : 'text-[#8E8E8E]'}>
                                {change.diff === 0 ? 'Same' : change.text}
                                <span className="text-[10px] text-[#7E7E7E]"> {change.basis}</span>
                              </span>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
