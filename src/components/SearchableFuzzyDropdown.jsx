import React, { useState, useMemo, useRef, useEffect } from 'react';
import Fuse from 'fuse.js';
import { ChevronDown, X, Search } from 'lucide-react';

/**
 * Searchable fuzzy dropdown styled for the BrokeUp black-and-gold terminal.
 * Works both as a click-to-browse dropdown and a real-time Fuse.js fuzzy search input.
 */
export default function SearchableFuzzyDropdown({
  label,
  placeholder,
  options = [],
  selectedValue,
  onSelect,
  icon: Icon,
  renderOptionMeta,
}) {
  const [inputText, setInputText] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === selectedValue) || null,
    [options, selectedValue]
  );

  // Sync display text when external selection changes
  useEffect(() => {
    if (!isOpen) {
      setInputText(selectedOption ? selectedOption.label : '');
    }
  }, [selectedOption, isOpen]);

  const fuse = useMemo(() => {
    return new Fuse(options, {
      keys: [
        { name: 'label', weight: 0.6 },
        { name: 'shortName', weight: 0.2 },
        { name: 'aliases', weight: 0.2 },
      ],
      threshold: 0.42,
      distance: 100,
      minMatchCharLength: 1,
      includeScore: true,
      ignoreLocation: true,
    });
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = inputText.trim();
    // If the input text exactly equals the currently selected label and user hasn't typed a new filter, show all options
    if (!q || (selectedOption && q === selectedOption.label && isOpen)) {
      return options;
    }
    return fuse.search(q).map((r) => r.item);
  }, [inputText, options, fuse, selectedOption, isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [inputText, isOpen]);

  useEffect(() => {
    function handleOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
        setInputText(selectedOption ? selectedOption.label : '');
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [selectedOption]);

  const handleChoose = (opt) => {
    onSelect(opt.value);
    setInputText(opt.label);
    setIsOpen(false);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onSelect(null);
    setInputText('');
    setIsOpen(false);
  };

  const handleKeyDown = (e) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setIsOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filteredOptions.length ? (prev + 1) % filteredOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length ? (prev - 1 + filteredOptions.length) % filteredOptions.length : 0
      );
    } else if (e.key === 'Enter' && isOpen && filteredOptions[activeIndex]) {
      e.preventDefault();
      handleChoose(filteredOptions[activeIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setInputText(selectedOption ? selectedOption.label : '');
      inputRef.current?.blur();
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <label className="block text-[11px] font-bold uppercase tracking-[0.18em] text-[#B89B49] mb-2">
        {label}
      </label>

      <div
        onClick={() => {
          setIsOpen(true);
          if (selectedOption && inputText === selectedOption.label) {
            setInputText('');
          }
          inputRef.current?.focus();
        }}
        className={`relative flex items-center rounded-xl bg-[#0B0B0B] border transition-all cursor-text ${
          isOpen
            ? 'border-[#D4AF37] ring-1 ring-[#D4AF37]/40'
            : selectedOption
              ? 'border-[#D4AF37]/60'
              : 'border-[#D4AF37]/30 hover:border-[#D4AF37]/55'
        }`}
      >
        <div className="pl-3.5 pr-2 text-[#D4AF37]/80 pointer-events-none">
          {Icon ? <Icon className="w-4 h-4" /> : <Search className="w-4 h-4" />}
        </div>

        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onFocus={() => {
            setIsOpen(true);
            if (selectedOption && inputText === selectedOption.label) {
              setInputText('');
            }
          }}
          onChange={(e) => {
            setInputText(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={selectedOption ? selectedOption.label : placeholder}
          className="w-full bg-transparent text-sm text-[#F5E7BC] placeholder-[#8A7D56] py-3 pr-16 focus:outline-none"
        />

        <div className="absolute right-2.5 flex items-center gap-1">
          {selectedOption && (
            <button
              type="button"
              onClick={handleClear}
              title={`Clear ${label}`}
              className="p-1 rounded text-[#A3A3A3] hover:text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              setIsOpen((o) => !o);
              if (!isOpen) inputRef.current?.focus();
            }}
            className="p-1 text-[#D4AF37]/75 hover:text-[#D4AF37] transition-transform cursor-pointer"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 mt-2 max-h-72 overflow-y-auto rounded-xl bg-[#111111] border border-[#D4AF37]/40 shadow-2xl shadow-black/95 z-50">
          {filteredOptions.length === 0 ? (
            <div className="px-4 py-4 text-xs text-[#A3A3A3] text-center">
              No matching options found for &ldquo;{inputText}&rdquo;.
            </div>
          ) : (
            <ul className="divide-y divide-[#D4AF37]/10">
              {filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === selectedValue;
                const isActive = idx === activeIndex;
                return (
                  <li key={opt.value}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChoose(opt)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#D4AF37]/20 text-[#F5E7BC] font-semibold'
                          : isActive
                            ? 'bg-[#D4AF37]/12 text-[#F5E7BC]'
                            : 'text-[#E0D4AC] hover:bg-[#D4AF37]/8'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {renderOptionMeta && (
                        <span className="shrink-0">{renderOptionMeta(opt)}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
