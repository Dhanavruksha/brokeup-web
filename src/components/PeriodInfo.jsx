import React, { useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * "i" icon beside a rate when the same update holds different rates for different periods,
 * or when the AMC's file gives the rate for only part of the quarter. It stays until the next upload.
 * Opens on hover, on keyboard focus, and on tap for phones. Renders nothing for ordinary funds.
 */
export default function PeriodInfo({ rates }) {
  const [pos, setPos] = useState(null);
  const periods = rates?.periods;
  const validPeriod = rates?.validPeriod;
  if (!periods && !validPeriod) return null;
  const validText = validPeriod ? `Rate given only for ${validPeriod}.` : '';

  const show = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left - 140), Math.max(8, window.innerWidth - 308));
    setPos(r.bottom + 190 > window.innerHeight ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
  };
  const hide = () => setPos(null);
  const describe = (p) => `${p.label}: ${p.incl} Incl. GST, ${p.excl} Excl. GST${p.shown ? ' (shown here)' : ''}`;

  return (
    <span
      role="img"
      tabIndex={0}
      aria-label={[validText, periods && `This fund has different rates for different periods. ${periods.map(describe).join('. ')}`].filter(Boolean).join(' ')}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={(e) => {
        e.stopPropagation();
        show(e);
      }}
      className="relative inline-flex align-middle mr-2.5 cursor-help rounded-full focus:outline-2 focus:outline-orange-300"
    >
      <span aria-hidden="true" className="absolute -inset-1 rounded-full bg-orange-500/45 animate-pulse motion-reduce:animate-none" />
      <span aria-hidden="true" className="relative w-[18px] h-[18px] rounded-full bg-orange-500 text-black font-sans font-black text-[13px] leading-none flex items-center justify-center">
        i
      </span>
      {pos && createPortal(
        <div
          role="tooltip"
          style={{ position: 'fixed', width: 300, zIndex: 100, ...pos }}
          className="rounded-lg bg-[#161616] border border-orange-400/70 shadow-2xl shadow-black p-3 text-left text-xs text-[#E5E5E5] space-y-2 pointer-events-none"
        >
          {validPeriod && (
            <div>
              <div className="font-bold text-orange-300">Rate given only for this period</div>
              <div className="font-mono">{validPeriod}</div>
            </div>
          )}
          {periods && <div className="font-bold text-orange-300">Different rates for different periods</div>}
          {periods?.map((p) => (
            <div key={p.label}>
              <div className="text-[#D4AF37] font-semibold">{p.label}{p.shown ? ' (shown here)' : ''}</div>
              <div className="font-mono">{p.incl} Incl. GST / {p.excl} Excl. GST</div>
            </div>
          ))}
        </div>,
        document.body
      )}
    </span>
  );
}
