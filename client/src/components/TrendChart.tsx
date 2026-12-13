import React, { useState } from 'react';
import type { Transaction } from '../types';
import { formatMonthLabel, formatShortMonth, formatYen, shiftMonth, summarizeMonth } from '../utils';

interface TrendChartProps {
  transactions: Transaction[];
  activeMonth: string;
}

export const TrendChart: React.FC<TrendChartProps> = ({ transactions, activeMonth }) => {
  const [chartMode, setChartMode] = useState<'io' | 'net'>('io');
  const [selectedYm, setSelectedYm] = useState<string>(activeMonth);

  const months: Array<{ ym: string; label: string; income: number; expense: number; net: number }> = [];
  for (let i = -5; i <= 0; i++) {
    const ym = shiftMonth(activeMonth, i);
    const s = summarizeMonth(transactions, ym);
    months.push({ ym, label: formatShortMonth(ym), income: s.income, expense: s.expense, net: s.net });
  }

  const activeBar = months.find(m => m.ym === selectedYm) || months[months.length - 1];
  const maxVal = Math.max(
    100_000,
    ...months.map(m => (chartMode === 'io' ? Math.max(m.income, m.expense) : Math.abs(m.net)))
  );
  const niceMax = Math.ceil(maxVal / 50_000) * 50_000;

  const svgW = 600;
  const svgH = 220;
  const padL = 58;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const groupW = plotW / months.length;

  return (
    <section className="surface-card stack-md" style={{ padding: 20 }}>
      <div className="row-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1 className="text-lg font-bold" style={{ margin: 0 }}>
            6ヶ月収支推移
          </h1>
          <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
            月をタップして内訳を確認
          </p>
        </div>
        <div className="seg-control">
          <button
            type="button"
            onClick={() => setChartMode('io')}
            className={`seg-btn ${chartMode === 'io' ? 'is-active' : ''}`}
          >
            収入 vs 支出
          </button>
          <button
            type="button"
            onClick={() => setChartMode('net')}
            className={`seg-btn ${chartMode === 'net' ? 'is-active' : ''}`}
          >
            月間貯蓄額
          </button>
        </div>
      </div>

      <div className="surface-subtle row-between num" style={{ padding: '10px 14px', flexWrap: 'wrap' }}>
        <span className="text-sm font-bold">{formatMonthLabel(activeBar.ym)}</span>
        <div className="row-wrap" style={{ gap: 16 }}>
          <span className="text-xs">
            収入: <strong style={{ color: 'var(--success)' }}>{formatYen(activeBar.income)}</strong>
          </span>
          <span className="text-xs">
            支出: <strong style={{ color: 'var(--primary)' }}>{formatYen(activeBar.expense)}</strong>
          </span>
          <span className="text-xs">
            収支:{' '}
            <strong style={{ color: activeBar.net >= 0 ? 'var(--foreground)' : 'var(--error)' }}>
              {formatYen(activeBar.net, true)}
            </strong>
          </span>
        </div>
      </div>

      <div style={{ width: '100%', overflowX: 'auto' }}>
        <svg viewBox={`0 0 ${svgW} ${svgH}`} style={{ width: '100%', minWidth: 340, height: 'auto' }} role="img" aria-label="6ヶ月収支推移グラフ">
          {[0, 0.5, 1].map(r => {
            const val = Math.round(niceMax * r);
            const y = padT + plotH - r * plotH;
            const label = val === 0 ? '¥0' : `¥${Math.round(val / 10000)}万`;
            return (
              <g key={r}>
                <line
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke="var(--border)"
                  strokeDasharray={r === 0 ? undefined : '3 3'}
                />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="12" fill="var(--muted-foreground)" className="num">
                  {label}
                </text>
              </g>
            );
          })}

          {months.map((m, idx) => {
            const cx = padL + idx * groupW + groupW / 2;
            const isSel = m.ym === activeBar.ym;
            const hInc = (m.income / niceMax) * plotH;
            const hExp = (m.expense / niceMax) * plotH;
            const hNet = (Math.max(m.net, 0) / niceMax) * plotH;

            return (
              <g key={m.ym} onClick={() => setSelectedYm(m.ym)} style={{ cursor: 'pointer' }}>
                {isSel && (
                  <rect
                    x={cx - groupW * 0.42}
                    y={padT - 4}
                    width={groupW * 0.84}
                    height={plotH + 8}
                    rx="8"
                    fill="color-mix(in srgb, var(--primary) 8%, transparent)"
                  />
                )}
                <rect x={cx - groupW / 2} y={padT} width={groupW} height={plotH + padB} fill="transparent" />
                {chartMode === 'io' ? (
                  <>
                    <rect x={cx - 18} y={padT + plotH - hInc} width={16} height={Math.max(hInc, 2)} rx="4" fill="var(--success)" />
                    <rect x={cx + 2} y={padT + plotH - hExp} width={16} height={Math.max(hExp, 2)} rx="4" fill="var(--primary)" />
                  </>
                ) : (
                  <rect
                    x={cx - 12}
                    y={padT + plotH - hNet}
                    width={24}
                    height={Math.max(hNet, 3)}
                    rx="5"
                    fill={m.net >= 0 ? 'var(--primary)' : 'var(--error)'}
                  />
                )}
                <text
                  x={cx}
                  y={svgH - 8}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight={isSel ? '700' : '500'}
                  fill={isSel ? 'var(--primary)' : 'var(--muted-foreground)'}
                >
                  {m.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {chartMode === 'io' && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 16 }} className="text-xs text-muted">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: 'var(--success)' }} />
            収入
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: 'var(--primary)' }} />
            支出
          </span>
        </div>
      )}
    </section>
  );
};
