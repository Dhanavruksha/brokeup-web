import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck, Users } from 'lucide-react';

const MIN_LENGTH = 8;
const EMPTY = { newId: '', repeatId: '', currentAdminId: '' };

function IdField({ id, label, value, onChange, show, disabled }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-[#B89B49] mb-1.5">{label}</label>
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="new-password"
        maxLength={64}
        disabled={disabled}
        className="w-full bg-[#0B0B0B] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl px-3.5 py-2.5 text-sm text-[#F5E7BC] focus:outline-none disabled:opacity-50"
      />
    </div>
  );
}

function ChangeIdCard({ role, title, icon: Icon, effect }) {
  const [values, setValues] = useState(EMPTY);
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const set = (key) => (value) => {
    setValues((v) => ({ ...v, [key]: value }));
    setMessage(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const newId = values.newId.trim();
    if (newId.length < MIN_LENGTH) {
      return setMessage({ type: 'error', text: `The new ID must have at least ${MIN_LENGTH} characters.` });
    }
    if (newId !== values.repeatId.trim()) {
      return setMessage({ type: 'error', text: 'The two new IDs do not match. Please type them again.' });
    }
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/access-id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, newId, currentAdminId: values.currentAdminId.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'The ID could not be changed. Please try again.');
      setValues(EMPTY);
      setShow(false);
      setMessage({ type: 'success', text: `${title} changed. The old one no longer works.` });
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const complete = values.newId.trim() && values.repeatId.trim() && values.currentAdminId.trim();

  return (
    <form onSubmit={handleSubmit} aria-label={`Change ${title}`} className="terminal-card rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="text-lg font-bold text-[#F5E7BC] flex items-center gap-2">
          <Icon className="w-5 h-5 text-[#D4AF37]" />
          Change {title}
        </h3>
        <p className="mt-1.5 text-xs text-[#A3A3A3]">{effect}</p>
      </div>

      <IdField id={`${role}-new`} label={`New ${title}`} value={values.newId} onChange={set('newId')} show={show} disabled={saving} />
      <IdField id={`${role}-repeat`} label={`Type the new ${title} again`} value={values.repeatId} onChange={set('repeatId')} show={show} disabled={saving} />
      <IdField id={`${role}-current`} label="Your current Admin ID (to confirm it is you)" value={values.currentAdminId} onChange={set('currentAdminId')} show={show} disabled={saving} />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving || !complete}
          className="px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#080808] hover:bg-[#E7C75D] font-bold text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Saving...' : `Change ${title}`}
        </button>
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="px-3 py-2.5 rounded-xl text-xs font-semibold text-[#A3A3A3] hover:text-[#F5E7BC] flex items-center gap-1.5 cursor-pointer"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          {show ? 'Hide what I type' : 'Show what I type'}
        </button>
      </div>

      {message && (
        <p role={message.type === 'error' ? 'alert' : 'status'} className={`text-sm ${message.type === 'error' ? 'text-rose-300' : 'text-emerald-300'}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}

/** Admin only: change the IDs that open the app. */
export default function ControlPage({ onBackHome }) {
  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      <section className="space-y-2">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D4AF37] hover:text-[#F5E7BC] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to AMC Directory
        </button>
        <h2 className="text-2xl font-bold text-[#F5E7BC]">Control</h2>
        <p className="text-xs text-[#A3A3A3] flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
          Use at least {MIN_LENGTH} characters and something hard to guess. IDs cannot be viewed later, so note the new one before you save it.
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <ChangeIdCard
          role="admin"
          title="Admin ID"
          icon={KeyRound}
          effect="You stay signed in here. Any other device signed in as admin is signed out."
        />
        <ChangeIdCard
          role="user"
          title="User ID"
          icon={Users}
          effect="All users are signed out and must enter the new ID, so share it with them."
        />
      </div>
    </main>
  );
}
