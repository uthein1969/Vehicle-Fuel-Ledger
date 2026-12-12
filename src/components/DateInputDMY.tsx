import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { formatDateDMY } from '../lib/format';

interface DateInputDMYProps {
  value: string;
  onChange: (nextIsoDate: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
}

function parseDmyToIso(raw: string): string | null {
  const cleaned = raw.trim().replace(/[-.]/g, '/');
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(cleaned);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function DateInputDMY({
  value,
  onChange,
  ariaLabel,
  placeholder = 'DD/MM/YYYY',
  className = '',
}: DateInputDMYProps) {
  const [text, setText] = useState<string>(value ? formatDateDMY(value) : '');
  const nativeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setText(value ? formatDateDMY(value) : '');
  }, [value]);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setText(next);

    if (!next.trim()) {
      onChange('');
      return;
    }

    const iso = parseDmyToIso(next);
    if (iso) {
      onChange(iso);
    }
  };

  const handleBlur = () => {
    if (!text.trim()) {
      setText('');
      if (value) onChange('');
      return;
    }
    const iso = parseDmyToIso(text);
    if (iso) {
      setText(formatDateDMY(iso));
      if (iso !== value) onChange(iso);
    } else {
      setText(value ? formatDateDMY(value) : '');
    }
  };

  const handleOpenPicker = () => {
    const el = nativeInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
      } catch {
        el.focus();
      }
    } else {
      el.focus();
    }
  };

  return (
    <div className={`relative flex items-center ${className}`}>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        aria-label={ariaLabel}
        maxLength={10}
        className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-3 pr-9 py-2 text-sm font-mono-num text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
      />
      <div className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-800">
        <Calendar className="h-4 w-4 pointer-events-none" />
        <input
          ref={nativeInputRef}
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onClick={handleOpenPicker}
          aria-label={`Choose ${ariaLabel}`}
          title="Select date from calendar"
          className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
}
