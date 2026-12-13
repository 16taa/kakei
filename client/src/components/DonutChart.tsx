import React, { useState } from 'react';
import type { Category } from '../types';
import { formatYen } from '../utils';

interface DonutChartProps {
  categories: Category[];
  byCategory: Record<string, number>;
  totalExpense: number;
  onSelectCategory: (catId: string) => void;
  onOpenAnalytics: () => void;
}

export const DonutChart: React.FC<DonutChartProps> = ({
  categories,
  byCategory,
  totalExpense,
  onSelectCategory,
  onOpenAnalytics
}) => {
  const [hoveredCatId, setHoveredCatId] = useState<string | null>(null);

  const expenseCategories = categories.filter(c => c.type === 'expense');
  const entries = expenseCategories
    .map(cat => ({ cat, amount: byCategory[cat.id] || 0 }))
    .filter(x => x.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const radius = 64;
  const circumference = 2 * Math.PI * radius;

  let acc = 0;
  const slices = entries.map(item => {
    const ratio = totalExpense > 0 ? item.amount / totalExpense : 0;
    const length = ratio * circumference;
    const dashOffset = -acc;
    acc += length;
    return { ...item, ratio, length, dashOffset };
  });

  const hovered = slices.find(s => s.cat.id === hoveredCatId);
  const centerLabel = hovered ? hovered.cat.name : '支出合計';
  const centerAmount = hovered ? hovered.amount : totalExpense;

  return (
    <section className="surface-card stack-md" style={{ padding: 20 }}>
      <div className="row-between">
        <div>
          <h2 className="text-base font-semibold" style={{ margin: 0 }}>
            カテゴリ別支出
          </h2>
          <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
            タップで該当カテゴリの履歴を表示
          </p>
        </div>
        <button type="button" onClick={onOpenAnalytics} className="btn-ghost text-xs font-semibold">
          予算を見る
        </button>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20
        }}
      >
        <div style={{ width: 176, height: 176, flexShrink: 0 }}>
          <svg width="176" height="176" viewBox="0 0 176 176" role="img" aria-label="カテゴリ別支出円グラフ">
            <circle
              cx="88"
              cy="88"
              r={radius}
              fill="none"
              stroke="color-mix(in srgb, var(--muted-foreground) 12%, transparent)"
              strokeWidth="19"
            />
            {slices.map(s => {
              const isHighlighted = hoveredCatId === s.cat.id;
              const dimmed = hoveredCatId !== null && !isHighlighted;
              return (
                <circle
                  key={s.cat.id}
                  cx="88"
                  cy="88"
                  r={radius}
                  fill="none"
                  stroke={`var(${s.cat.colorToken})`}
                  strokeWidth={isHighlighted ? 23 : 19}
                  strokeDasharray={`${Math.max(s.length - 1.5, 1)} ${circumference}`}
                  strokeDashoffset={s.dashOffset}
                  transform="rotate(-90 88 88)"
                  style={{
                    opacity: dimmed ? 0.35 : 1,
                    cursor: 'pointer',
                    transition: 'stroke-width 0.15s ease, opacity 0.15s ease'
                  }}
                  onMouseEnter={() => setHoveredCatId(s.cat.id)}
                  onMouseLeave={() => setHoveredCatId(null)}
                  onClick={() => onSelectCategory(s.cat.id)}
                />
              );
            })}
            <text x="88" y="80" textAnchor="middle" fontSize="12" fill="var(--muted-foreground)">
              {centerLabel}
            </text>
            <text x="88" y="102" textAnchor="middle" fontSize="16" fontWeight="700" fill="var(--foreground)" className="num">
              {formatYen(centerAmount)}
            </text>
          </svg>
        </div>

        <div style={{ flex: 1, minWidth: 200 }} className="stack-xs">
          {entries.length === 0 ? (
            <div className="text-xs text-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
              この月の支出はまだありません
            </div>
          ) : (
            entries.map(item => {
              const pct = totalExpense > 0 ? Math.round((item.amount / totalExpense) * 100) : 0;
              const isHovered = hoveredCatId === item.cat.id;
              return (
                <button
                  key={item.cat.id}
                  type="button"
                  onMouseEnter={() => setHoveredCatId(item.cat.id)}
                  onMouseLeave={() => setHoveredCatId(null)}
                  onClick={() => onSelectCategory(item.cat.id)}
                  className={isHovered ? 'tint-accent' : ''}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 10,
                    border: 'none',
                    background: isHovered ? undefined : 'transparent',
                    textAlign: 'left'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 999,
                        backgroundColor: `var(${item.cat.colorToken})`,
                        flexShrink: 0
                      }}
                    />
                    <span className="text-sm font-semibold truncate">{item.cat.name}</span>
                  </span>
                  <span className="num" style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    <span className="text-xs text-muted">{pct}%</span>
                    <span className="text-sm font-semibold">{formatYen(item.amount)}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
};
