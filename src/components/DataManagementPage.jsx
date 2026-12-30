import React, { useState, useEffect, useRef } from 'react';
import {
  UploadCloud,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileWarning,
  FileCheck2,
  ShieldAlert,
  ArrowLeft,
  Calendar,
  Clock,
  History,
  X,
} from 'lucide-react';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const THIS_YEAR = new Date().getFullYear();
const YEARS = [THIS_YEAR - 1, THIS_YEAR, THIS_YEAR + 1];
const SUPPORTED = /\.(pdf|xlsx|xls|csv)$/i;
const SELECT_CLASS =
  'w-full bg-[#0B0B0B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl px-3.5 py-2.5 text-sm text-[#F5E7BC] focus:outline-none disabled:opacity-55';

export default function DataManagementPage({ directory, onRefreshAll, onBackHome, onOpenHistory }) {
  const [mode, setMode] = useState(''); // '' | 'new' | 'add' | 'redo' (asked for every upload)
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [files, setFiles] = useState([]);
  const [updating, setUpdating] = useState(false);
  const [savingMonth, setSavingMonth] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [failedFiles, setFailedFiles] = useState([]);
  const [newlyUndealt, setNewlyUndealt] = useState([]);
  const [history, setHistory] = useState([]);
  const [flaggedRecords, setFlaggedRecords] = useState([]);
  const [verifyInputs, setVerifyInputs] = useState({});
  const fileInputRef = useRef(null);

  const sourceFiles = directory?.sourceFiles || [];
  const liveMonth = directory?.meta?.dataMonth || '';
  const availableAmcs = directory?.counters?.availableAmcs || 0;
  const chosenPeriod = month && year ? `${month} ${year}` : '';
  const daysInMonth = month ? new Date(Number(year) || 2028, MONTHS.indexOf(month) + 1, 0).getDate() : 31;
  const chosenDate = day && Number(day) <= daysInMonth && chosenPeriod ? `${day} ${chosenPeriod}` : '';
  const busy = updating || savingMonth;

  const loadHistory = async () => {
    try {
      const res = await fetch('/api/admin/update-history');
      if (res.ok) setHistory((await res.json()).logs || []);
    } catch { /* history is only informational */ }
  };

  const loadFlaggedAndPending = async () => {
    try {
      const res = await fetch('/api/flagged');
      if (res.ok) setFlaggedRecords((await res.json()).records || []);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    loadHistory();
    loadFlaggedAndPending();
  }, []);

  const addFiles = (fileList) => {
    const picked = Array.from(fileList || []);
    const usable = picked.filter((f) => SUPPORTED.test(f.name));
    setFailedFiles([]);
    setStatusMessage(
      usable.length < picked.length
        ? { type: 'error', text: `${picked.length - usable.length} file(s) were left out. Only PDF, Excel and CSV files can be used.` }
        : null
    );
    // Picking a file with the same name again replaces the earlier pick
    setFiles((prev) => [...prev.filter((p) => !usable.some((u) => u.name === p.name)), ...usable]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUpdateNow = async () => {
    setUpdating(true);
    setStatusMessage(null);
    setFailedFiles([]);
    setNewlyUndealt([]);
    try {
      const form = new FormData();
      form.append('mode', mode);
      form.append('dataMonth', chosenDate);
      for (const file of files) form.append('files', file);
      const res = await fetch('/api/admin/update', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The update did not finish. Please try again.');

      const failed = (data.fileResults || []).filter((r) => r.status !== 'PROCESSED');
      setFailedFiles(failed);
      setNewlyUndealt(data.newlyUndealt || []);
      setStatusMessage({
        type: data.inserted === 0 || data.warning ? 'error' : failed.length > 0 ? 'info' : 'success',
        text: [data.summaryMessage, data.warning].filter(Boolean).join(' '),
      });
      // Keep the files selected if something needs another try
      if (data.inserted > 0 && !data.warning) {
        setFiles([]);
        setMode('');
      }
      await Promise.all([onRefreshAll(), loadHistory(), loadFlaggedAndPending()]);
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof TypeError ? 'Lost connection to BrokeUp. Check Recent Update History below before trying again.' : err.message,
      });
      await loadHistory();
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveMonthOnly = async () => {
    setSavingMonth(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/admin/data-month', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataMonth: chosenDate }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not change the date.');
      setStatusMessage({ type: 'success', text: `Everyone now sees "Updated on: ${data.dataMonth}".` });
      await onRefreshAll();
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setSavingMonth(false);
    }
  };

  const handleResolveFlagged = async (id, action) => {
    try {
      const res = await fetch(`/api/flagged/${id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          verifiedRateDisplay: verifyInputs[id] || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Resolution failed');
      await onRefreshAll();
      await loadFlaggedAndPending();
    } catch (err) {
      setStatusMessage({ type: 'error', text: err.message });
    }
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      <div>
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D4AF37] hover:text-[#F5E7BC] transition-colors mb-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to AMC Directory
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-bold text-[#F5E7BC]">Data Management</h2>
          <button
            type="button"
            onClick={onOpenHistory}
            className="px-4 py-2.5 rounded-xl bg-[#141414] border border-[#D4AF37]/45 text-[#D4AF37] hover:bg-[#D4AF37]/15 font-semibold text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer"
          >
            <History className="w-4 h-4" />
            Historical Data
          </button>
        </div>
        <p className="text-xs text-[#A3A3A3] mt-1">
          Everyone currently sees: Updated on <strong className="text-[#D4AF37]">{liveMonth || '(no date set)'}</strong>
        </p>
      </div>

      <section className="terminal-card rounded-2xl p-6 space-y-5 border border-[#D4AF37]/40">
        <h3 className="text-lg font-bold text-[#F5E7BC]">Quarterly Update</h3>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#B89B49] flex items-center gap-1.5">
            <UploadCloud className="w-3.5 h-3.5" />
            1. Upload the brokerage files
          </div>
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!busy) addFiles(e.dataTransfer.files);
            }}
            className="block border-2 border-dashed border-[#D4AF37]/35 hover:border-[#D4AF37]/75 focus-within:border-[#D4AF37] rounded-xl p-7 text-center cursor-pointer transition-colors bg-[#0B0B0B]/70"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              disabled={busy}
              accept=".pdf,.xlsx,.xls,.csv"
              className="sr-only"
              onChange={(e) => addFiles(e.target.files)}
            />
            <UploadCloud className="w-9 h-9 text-[#D4AF37] mx-auto mb-2" />
            <div className="text-base font-semibold text-[#F5E7BC]">Click to select files, or drop them here</div>
            <p className="text-xs text-[#9E9E9E] mt-1">PDF, Excel or CSV. Keep the AMC name in each file name.</p>
          </label>

          {files.length > 0 && (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2">
              {files.map((f) => (
                <li key={f.name} className="flex items-center justify-between gap-2 bg-[#0C0C0C] border border-[#D4AF37]/20 rounded-lg px-3 py-2 text-xs text-[#F5E7BC]">
                  <span className="truncate" title={f.name}>{f.name}</span>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Remove ${f.name}`}
                    onClick={() => setFiles((prev) => prev.filter((p) => p !== f))}
                    className="text-[#A3A3A3] hover:text-rose-300 cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#B89B49] flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            2. Fill in the date, month and year
          </div>
          <div className="grid grid-cols-3 gap-3 max-w-lg">
            <select aria-label="Date" value={Number(day) <= daysInMonth ? day : ''} onChange={(e) => setDay(e.target.value)} disabled={busy} className={SELECT_CLASS}>
              <option value="">Date</option>
              {Array.from({ length: daysInMonth }, (_, i) => String(i + 1)).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} disabled={busy} className={SELECT_CLASS}>
              <option value="">Month</option>
              {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} disabled={busy} className={SELECT_CLASS}>
              <option value="">Year</option>
              {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </div>

        <fieldset className="space-y-1.5" disabled={busy}>
          <legend className="text-[11px] font-bold uppercase tracking-wider text-[#B89B49] mb-1.5">3. What is this upload?</legend>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                value: 'new',
                title: 'Start a new quarter',
                text: `The current data moves to Historical Data. AMCs without a file in this upload become UNDEALT (${availableAmcs} AMCs have data now).`,
              },
              {
                value: 'add',
                title: 'Add a missed file to the current quarter',
                text: 'Adds or corrects only the AMCs in this upload. All other AMCs stay as they are.',
              },
              {
                value: 'redo',
                title: 'Redo the current quarter',
                text: 'Use this if the last upload had a mistake. Upload all the files again. The mistaken data is not kept in Historical Data.',
              },
            ].map((option) => (
              <label
                key={option.value}
                className={`flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition-colors ${
                  mode === option.value ? 'border-[#D4AF37] bg-[#D4AF37]/10' : 'border-[#D4AF37]/25 bg-[#0B0B0B] hover:border-[#D4AF37]/60'
                }`}
              >
                <input
                  type="radio"
                  name="update-mode"
                  value={option.value}
                  checked={mode === option.value}
                  onChange={() => setMode(option.value)}
                  className="mt-1 accent-[#D4AF37]"
                />
                <span>
                  <span className="block text-sm font-semibold text-[#F5E7BC]">{option.title}</span>
                  <span className="block text-xs text-[#A3A3A3] mt-0.5">{option.text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#B89B49]">4. Publish to everyone</div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleUpdateNow}
              disabled={busy || !mode || !chosenDate || files.length === 0}
              className="px-6 py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E7C75D] text-[#080808] font-bold text-sm uppercase tracking-wider flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-4 h-4 ${updating ? 'animate-spin' : ''}`} />
              {updating ? 'Updating...' : 'Update Now'}
            </button>
            <button
              type="button"
              onClick={handleSaveMonthOnly}
              disabled={busy || !chosenDate}
              className="px-4 py-3 rounded-xl text-xs font-semibold text-[#A3A3A3] hover:text-[#F5E7BC] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {savingMonth ? 'Saving...' : 'Change date only'}
            </button>
          </div>
          {updating && files.length > 0 && (
            <p role="status" className="text-xs text-[#F5E7BC]">
              Reading {files.length} file(s). This can take a few minutes. Please keep this page open.
            </p>
          )}
        </div>

        {statusMessage && (
          <div
            role="alert"
            className={`rounded-xl px-4 py-3 text-sm flex items-center gap-3 border ${
              statusMessage.type === 'error'
                ? 'bg-rose-500/10 border-rose-400/35 text-rose-200'
                : statusMessage.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
                  : 'bg-[#D4AF37]/10 border-[#D4AF37]/35 text-[#F5E7BC]'
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{statusMessage.text}</span>
          </div>
        )}

        {failedFiles.length > 0 && (
          <div className="rounded-xl px-4 py-3 text-xs border bg-rose-500/10 border-rose-400/35 text-rose-200 space-y-1">
            <div className="font-bold">These files were not published:</div>
            {failedFiles.map((f) => (
              <div key={f.filename}><strong>{f.filename}</strong>: {f.errorMessage}</div>
            ))}
          </div>
        )}

        {newlyUndealt.length > 0 && (
          <div className="rounded-xl px-4 py-3 text-xs border bg-[#0C0C0C] border-[#D4AF37]/25 text-[#A3A3A3] space-y-1">
            <div className="font-bold text-[#F5E7BC]">Now UNDEALT (no file published this quarter):</div>
            <div>{newlyUndealt.join(', ')}</div>
            <div>Missed one? Upload its file and choose "Add a missed file to the current quarter".</div>
          </div>
        )}

        {history && history.length > 0 && (
          <div className="pt-3 border-t border-[#D4AF37]/15">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#B89B49] flex items-center gap-1.5 mb-2">
              <Clock className="w-3.5 h-3.5" />
              Recent Update History
            </h4>
            <div className="overflow-x-auto border border-[#D4AF37]/20 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0C0C0C] text-[#B89B49] uppercase">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Updated On</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3 text-right">Files</th>
                    <th className="py-2 px-3 text-right">Rates</th>
                    <th className="py-2 px-3">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4AF37]/10">
                  {history.slice(0, 8).map((log) => (
                    <tr key={log.id} className="hover:bg-[#D4AF37]/5">
                      <td className="py-2 px-3 whitespace-nowrap text-[#A3A3A3]">
                        {new Date(log.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-[#F5E7BC]">{log.dataMonth || '—'}</td>
                      <td className="py-2 px-3 whitespace-nowrap font-semibold text-[#D4AF37]">{log.status}</td>
                      <td className="py-2 px-3 text-right font-mono">{log.filesNewOrChanged}/{log.filesChecked}</td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-300">{log.recordsInserted}</td>
                      <td className="py-2 px-3 text-[#A3A3A3]">{log.summaryMessage}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Flagged / Manual Verification Queue */}
      <section className="terminal-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#F5E7BC] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            Manual Verification & Conflict Queue ({flaggedRecords.length})
          </h3>
        </div>
        {flaggedRecords.length === 0 ? (
          <p className="text-xs text-[#9E9E9E] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            All extracted records are cleanly classified and conflict-free.
          </p>
        ) : (
          <div className="space-y-2.5">
            {flaggedRecords.map((rec) => (
              <div
                key={rec.id}
                className="bg-[#0C0C0C] border border-amber-400/30 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-[#F5E7BC]">
                    {rec.amc_name} — {rec.scheme_name} ({rec.year_label})
                  </div>
                  <div className="text-amber-300/90 mt-0.5">
                    {rec.conflict_details || rec.verification_reason || rec.gst_reason}
                  </div>
                  <div className="text-[#8E8E8E] mt-0.5">
                    Source: {rec.source_filename} ({rec.source_location})
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    placeholder="Explicit incl. GST %"
                    value={verifyInputs[rec.id] || ''}
                    onChange={(e) => setVerifyInputs((p) => ({ ...p, [rec.id]: e.target.value }))}
                    className="bg-[#141414] border border-[#D4AF37]/30 rounded px-2.5 py-1.5 text-xs text-[#F5E7BC] w-36"
                  />
                  <button
                    type="button"
                    onClick={() => handleResolveFlagged(rec.id, 'verify_explicit_rate')}
                    className="px-2.5 py-1.5 rounded bg-[#D4AF37] text-[#080808] font-semibold cursor-pointer"
                  >
                    Verify Rate
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveFlagged(rec.id, 'dismiss_flag')}
                    className="px-2.5 py-1.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/30 cursor-pointer"
                  >
                    Keep As Shown
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Source Files & Unsupported Files Audit */}
      <section className="terminal-card rounded-2xl p-6 space-y-4">
        <h3 className="text-base font-bold text-[#F5E7BC]">Processed & Unprocessable Source Files ({sourceFiles.length})</h3>
        <div className="overflow-x-auto border border-[#D4AF37]/20 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0C0C0C] text-[#B89B49] uppercase">
              <tr>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Filename</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3 text-right">Records</th>
                <th className="py-2.5 px-3">Notes / Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D4AF37]/10">
              {sourceFiles.map((f) => (
                <tr key={f.id} className="hover:bg-[#D4AF37]/5">
                  <td className="py-2.5 px-3">
                    {f.status === 'PROCESSED' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                        <FileCheck2 className="w-3.5 h-3.5" /> PROCESSED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                        {f.status === 'UNSUPPORTED' ? <FileWarning className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        {f.status}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-[#F5E7BC]">{f.filename}</td>
                  <td className="py-2.5 px-3 font-mono text-[#A3A3A3]">{f.file_type}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{f.records_extracted}</td>
                  <td className="py-2.5 px-3 text-[#A3A3A3]">{f.error_message || 'Extracted cleanly'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
