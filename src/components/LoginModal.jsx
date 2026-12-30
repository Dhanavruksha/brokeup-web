import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, AlertCircle, Loader2 } from 'lucide-react';
import BrokeUpLogo from './BrokeUpLogo.jsx';

export default function LoginModal({ authConfigured = true, onLoginSuccess }) {
  const [accessId, setAccessId] = useState('');
  const [showId, setShowId] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const trimmed = accessId.trim();
    if (!trimmed) {
      setError('Please enter your Access ID.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Invalid Access ID. Please try again.');
        return;
      }
      setAccessId('');
      onLoginSuccess(data.role);
    } catch {
      setError('Unable to reach the server. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#080808] text-[#D4AF37] flex flex-col items-center justify-center px-4 py-10 relative overflow-hidden">
      {/* Subtle radial glow matching BrokeUp branding */}
      <div
        className="pointer-events-none fixed inset-0 opacity-30"
        style={{
          background:
            'radial-gradient(circle at 50% 35%, rgba(212,175,55,0.18), transparent 55%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md terminal-card rounded-2xl p-7 sm:p-8 border border-[#D4AF37]/40 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <BrokeUpLogo className="w-16 h-14 mb-3" />
          <h1 className="text-3xl font-extrabold tracking-tight gold-3d-text leading-none">
            BrokeUp
          </h1>
          <span className="text-[11px] uppercase tracking-[0.22em] gold-3d-subtitle font-bold mt-1.5">
            Brokerage Update Terminal
          </span>
          <p className="text-xs text-[#9E9E9E] mt-3 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#D4AF37]/80" />
            Protected Company Portal — Enter Your Access ID
          </p>
        </div>

        {!authConfigured && (
          <div className="mb-4 rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 text-xs text-amber-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Access IDs are not set up on the server yet. Please add <strong>ADMIN_ID</strong> and{' '}
              <strong>USER_ID</strong> in the server&apos;s <code>.env</code> file and restart.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="brokeup-access-id"
              className="block text-[11px] font-bold uppercase tracking-[0.16em] text-[#B89B49] mb-2"
            >
              Access ID
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#D4AF37]/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="brokeup-access-id"
                type={showId ? 'text' : 'password'}
                value={accessId}
                onChange={(e) => {
                  setAccessId(e.target.value);
                  if (error) setError('');
                }}
                placeholder="Enter User or Admin ID"
                autoFocus
                autoComplete="off"
                disabled={submitting || !authConfigured}
                className="w-full bg-[#0C0C0C] border border-[#D4AF37]/35 focus:border-[#D4AF37] rounded-xl pl-10 pr-11 py-3 text-sm text-[#F5E7BC] placeholder-[#6E6E6E] focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/25 transition-all disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowId((s) => !s)}
                aria-label={showId ? 'Hide ID' : 'Show ID'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8E8E8E] hover:text-[#D4AF37] transition-colors cursor-pointer"
              >
                {showId ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-400/35 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !authConfigured}
            className="w-full py-3 rounded-xl bg-[#D4AF37] hover:bg-[#E7C75D] text-[#080808] font-bold text-sm uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Verifying...
              </>
            ) : (
              'Enter BrokeUp'
            )}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#D4AF37]/15 text-[11px] text-[#7E7E7E] flex items-center justify-center gap-1.5 text-center">
          <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]/70 shrink-0" />
          <span>Confidential internal data. Enter your assigned User or Admin ID.</span>
        </div>
      </div>
    </div>
  );
}
