import React, { useEffect, useRef, useState } from 'react';
import { formatMonthLabel, getTodayJst, shiftMonth } from '../utils';
import { Icon } from './Icons';

interface MonthYearPickerProps {
  activeMonth: string;
  onChangeMonth: (ym: string) => void;
  align?: 'left' | 'center' | 'right';
  compact?: boolean;
}

export const MonthYearPicker: React.FC<MonthYearPickerProps> = ({
  activeMonth,
  onChangeMonth,
  align = 'left',
  compact = false
}) => {
  const [open, setOpen] = useState(false);
  const [activeYearStr, activeMonthStr] = activeMonth.split('-');
  const activeYearNum = Number(activeYearStr) || Number(getTodayJst().slice(0, 4));
  const activeMonthNum = Number(activeMonthStr) || 1;
  const [pickerYear, setPickerYear] = useState(activeYearNum);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPickerYear(activeYearNum);
  }, [activeYearNum, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const currentJstMonth = getTodayJst().slice(0, 7);
  const baseYear = Number(currentJstMonth.slice(0, 4));
  const yearOptions: number[] = [];
  for (let y = baseYear - 10; y <= baseYear + 5; y++) {
    yearOptions.push(y);
  }
  if (!yearOptions.includes(pickerYear)) {
    yearOptions.push(pickerYear);
    yearOptions.sort((a, b) => a - b);
  }

  const pickMonth = (m: number) => {
    onChangeMonth(`${pickerYear}-${String(m).padStart(2, '0')}`);
    setOpen(false);
  };

  const alignClass =
    align === 'center' ? 'is-center' : align === 'right' ? 'is-right' : 'is-left';

  return (
    <div ref={wrapRef} className="month-picker-wrap">
      <div
        className={compact ? 'month-pill-compact' : ''}
        style={{ display: 'inline-flex', alignItems: 'center', gap: compact ? 2 : 6 }}
      >
        <button
          type="button"
          onClick={() => onChangeMonth(shiftMonth(activeMonth, -1))}
          className={compact ? 'btn-ghost' : 'btn-secondary'}
          style={{ padding: compact ? 4 : 8 }}
          aria-label="前の月"
        >
          <Icon name="chevLeft" size={compact ? 15 : 16} />
        </button>

        <button
          type="button"
          onClick={() => setOpen(v => !v)}
          className="btn-ghost num font-bold"
          style={{
            padding: compact ? '4px 6px' : '7px 10px',
            fontSize: compact ? 12 : 14,
            color: 'var(--foreground)',
            minWidth: compact ? 'auto' : 104,
            whiteSpace: 'nowrap',
            flexShrink: 0,
            gap: compact ? 3 : 5
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label="年月を選択"
        >
          <span>{formatMonthLabel(activeMonth)}</span>
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{
              opacity: 0.7,
              transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.15s ease'
            }}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => onChangeMonth(shiftMonth(activeMonth, 1))}
          className={compact ? 'btn-ghost' : 'btn-secondary'}
          style={{ padding: compact ? 4 : 8 }}
          aria-label="次の月"
        >
          <Icon name="chevRight" size={compact ? 15 : 16} />
        </button>
      </div>

      {open && (
        <div
          className={`month-picker-popover surface-card ${alignClass}`}
          role="dialog"
          aria-label="年月ピッカー"
        >
          <div className="row-between" style={{ gap: 8 }}>
            <button
              type="button"
              onClick={() => setPickerYear(y => y - 1)}
              className="btn-secondary"
              style={{ padding: '6px 8px' }}
              aria-label="前の年"
            >
              <Icon name="chevLeft" size={15} />
            </button>
            <select
              value={pickerYear}
              onChange={e => setPickerYear(Number(e.target.value))}
              className="input-field num font-bold"
              style={{ textAlign: 'center', padding: '6px 8px' }}
              aria-label="年を選択"
            >
              {yearOptions.map(y => (
                <option key={y} value={y}>
                  {y}年
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setPickerYear(y => y + 1)}
              className="btn-secondary"
              style={{ padding: '6px 8px' }}
              aria-label="次の年"
            >
              <Icon name="chevRight" size={15} />
            </button>
          </div>

          <div className="month-grid">
            {Array.from({ length: 12 }).map((_, idx) => {
              const m = idx + 1;
              const isActive = pickerYear === activeYearNum && m === activeMonthNum;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => pickMonth(m)}
                  className={`month-grid-btn num ${isActive ? 'is-active' : ''}`}
                >
                  {m}月
                </button>
              );
            })}
          </div>

          <div className="row-between" style={{ paddingTop: 4, borderTop: '1px solid var(--card-border)' }}>
            <button
              type="button"
              onClick={() => {
                onChangeMonth(currentJstMonth);
                setOpen(false);
              }}
              className="btn-ghost text-xs font-semibold"
              style={{ color: 'var(--primary)' }}
            >
              今月へ戻る
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn-ghost text-xs">
              閉じる
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
