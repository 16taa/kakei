import React, { useState } from 'react';
import type { Category, Transaction } from '../types';
import {
  findCategory,
  formatCompactYen,
  formatDateJp,
  formatMonthLabel,
  formatYen,
  getPaymentMeta,
  getTintClassForToken,
  getTodayJst,
  PAYMENT_METHODS,
  sourceLabel
} from '../utils';
import { Icon } from '../components/Icons';
import { MonthYearPicker } from '../components/MonthYearPicker';

interface HistoryViewProps {
  activeMonth: string;
  categories: Category[];
  transactions: Transaction[];
  initialCategoryFilter: string;
  onChangeMonth: (ym: string) => void;
  onClearInitialFilter: () => void;
  onEditTx: (tx: Transaction) => void;
  onOpenNewForDate: (date: string) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  activeMonth,
  categories,
  transactions,
  initialCategoryFilter,
  onChangeMonth,
  onClearInitialFilter,
  onEditTx,
  onOpenNewForDate
}) => {
  const [subView, setSubView] = useState<'list' | 'calendar'>('list');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter || 'all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [selectedDate, setSelectedDate] = useState(() => {
    const today = getTodayJst();
    return today.startsWith(activeMonth) ? today : `${activeMonth}-01`;
  });

  React.useEffect(() => {
    if (initialCategoryFilter && initialCategoryFilter !== 'all') {
      setCategoryFilter(initialCategoryFilter);
      setTypeFilter('expense');
      onClearInitialFilter();
    }
  }, [initialCategoryFilter, onClearInitialFilter]);

  const monthTxs = transactions.filter(t => t.date.startsWith(activeMonth));
  const filtered = monthTxs.filter(t => {
    if (typeFilter !== 'all' && t.type !== typeFilter) return false;
    if (categoryFilter !== 'all' && t.categoryId !== categoryFilter) return false;
    if (paymentFilter !== 'all' && t.paymentMethod !== paymentFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const cat = findCategory(categories, t.categoryId).name.toLowerCase();
      const pay = getPaymentMeta(t.paymentMethod).name.toLowerCase();
      if (!t.memo.toLowerCase().includes(q) && !cat.includes(q) && !pay.includes(q)) return false;
    }
    return true;
  });

  const hasFilter = search.trim() !== '' || typeFilter !== 'all' || categoryFilter !== 'all' || paymentFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setCategoryFilter('all');
    setPaymentFilter('all');
  };

  // Group by date
  const groups: Array<{ date: string; items: Transaction[]; income: number; expense: number }> = [];
  const groupMap = new Map<string, { date: string; items: Transaction[]; income: number; expense: number }>();
  for (const t of filtered) {
    let g = groupMap.get(t.date);
    if (!g) {
      g = { date: t.date, items: [], income: 0, expense: 0 };
      groupMap.set(t.date, g);
      groups.push(g);
    }
    g.items.push(t);
    if (t.type === 'income') g.income += t.amount;
    else g.expense += t.amount;
  }

  // Calendar calculation
  const [yearNum, monthNum] = activeMonth.split('-').map(Number);
  const firstDayOfWeek = new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const todayStr = getTodayJst();

  const dayMap = new Map<string, { income: number; expense: number; items: Transaction[] }>();
  for (const t of monthTxs) {
    let d = dayMap.get(t.date);
    if (!d) {
      d = { income: 0, expense: 0, items: [] };
      dayMap.set(t.date, d);
    }
    d.items.push(t);
    if (t.type === 'income') d.income += t.amount;
    else d.expense += t.amount;
  }

  const effectiveCalDate = selectedDate.startsWith(activeMonth)
    ? selectedDate
    : todayStr.startsWith(activeMonth)
      ? todayStr
      : `${activeMonth}-01`;
  const selCalInfo = dayMap.get(effectiveCalDate) || { income: 0, expense: 0, items: [] };

  const renderRow = (tx: Transaction) => {
    const cat = findCategory(categories, tx.categoryId);
    const pay = getPaymentMeta(tx.paymentMethod);
    const badge = sourceLabel(tx.source);
    const isInc = tx.type === 'income';
    return (
      <button key={tx.id} type="button" onClick={() => onEditTx(tx)} className="tx-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <span className={`icon-box ${getTintClassForToken(cat.colorToken)}`}>
            <Icon name={cat.icon} size={18} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="row-wrap" style={{ gap: 6 }}>
              <span className="text-sm font-semibold truncate">{tx.memo || cat.name}</span>
              {badge && <span className="badge-pill tint-muted">{badge}</span>}
            </div>
            <div className="text-xs text-muted truncate">
              {cat.name} · {pay.short}
            </div>
          </div>
        </div>
        <div className="text-sm font-bold num" style={{ flexShrink: 0, color: isInc ? 'var(--success)' : 'var(--foreground)' }}>
          {isInc ? '+' : '-'}
          {formatYen(tx.amount)}
        </div>
      </button>
    );
  };

  return (
    <>
      <div className="row-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <h1 className="text-xl font-bold" style={{ margin: 0 }}>
            {formatMonthLabel(activeMonth)}の履歴
          </h1>
          <p className="text-xs text-muted num" style={{ margin: '2px 0 0' }}>
            全 {monthTxs.length} 件の収支
          </p>
        </div>
        <div className="seg-control">
          <button type="button" onClick={() => setSubView('list')} className={`seg-btn ${subView === 'list' ? 'is-active' : ''}`}>
            リスト
          </button>
          <button type="button" onClick={() => setSubView('calendar')} className={`seg-btn ${subView === 'calendar' ? 'is-active' : ''}`}>
            カレンダー
          </button>
        </div>
      </div>

      {subView === 'list' ? (
        <>
          <section className="surface-card stack-sm" style={{ padding: 16 }}>
            <div className="filter-grid">
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <span style={{ position: 'absolute', left: 11, color: 'var(--muted-foreground)', display: 'flex', pointerEvents: 'none' }}>
                  <Icon name="search" size={15} />
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="メモ・店名・カテゴリを検索..."
                  className="input-field"
                  style={{ paddingLeft: 34 }}
                />
              </div>

              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                className="input-field"
                aria-label="カテゴリ絞り込み"
              >
                <option value="all">すべてのカテゴリ</option>
                {categories.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={paymentFilter}
                onChange={e => setPaymentFilter(e.target.value)}
                className="input-field"
                aria-label="支払い方法絞り込み"
              >
                <option value="all">すべての支払い方法</option>
                {PAYMENT_METHODS.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="row-between" style={{ flexWrap: 'wrap' }}>
              <div className="row-wrap" style={{ gap: 6 }}>
                {(
                  [
                    { id: 'all', label: 'すべて' },
                    { id: 'expense', label: '支出のみ' },
                    { id: 'income', label: '収入のみ' }
                  ] as const
                ).map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setTypeFilter(p.id)}
                    className={`chip-btn ${typeFilter === p.id ? 'is-active tint-primary' : ''}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="row-wrap text-xs text-muted num">
                <span>
                  該当: <strong style={{ color: 'var(--foreground)' }}>{filtered.length}件</strong>
                </span>
                {hasFilter && (
                  <button type="button" onClick={resetFilters} className="btn-ghost text-xs" style={{ color: 'var(--link)' }}>
                    リセット
                  </button>
                )}
              </div>
            </div>
          </section>

          {groups.length === 0 ? (
            <section className="surface-card stack-sm" style={{ padding: 32, alignItems: 'center', textAlign: 'center' }}>
              <p className="text-sm text-muted" style={{ margin: 0 }}>
                条件に一致する取引がありません
              </p>
              <div className="row-wrap">
                {hasFilter && (
                  <button type="button" onClick={resetFilters} className="btn-secondary text-xs">
                    フィルタをリセット
                  </button>
                )}
                <button type="button" onClick={() => onOpenNewForDate(effectiveCalDate)} className="btn-primary text-xs">
                  + 収支を記録
                </button>
              </div>
            </section>
          ) : (
            <div className="stack-sm">
              {groups.map(g => (
                <section key={g.date} className="surface-card stack-xs" style={{ padding: 16 }}>
                  <div
                    className="row-between"
                    style={{ paddingBottom: 8, marginBottom: 4, borderBottom: '1px solid var(--card-border)' }}
                  >
                    <span className="text-xs font-semibold text-muted">{formatDateJp(g.date)}</span>
                    <div className="row-wrap text-xs font-semibold num" style={{ gap: 12 }}>
                      {g.income > 0 && <span style={{ color: 'var(--success)' }}>+{formatYen(g.income)}</span>}
                      {g.expense > 0 && <span>-{formatYen(g.expense)}</span>}
                    </div>
                  </div>
                  <div>{g.items.map(renderRow)}</div>
                </section>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <section className="surface-card stack-sm" style={{ padding: 18 }}>
            <div className="row-between" style={{ flexWrap: 'wrap', paddingBottom: 4 }}>
              <MonthYearPicker activeMonth={activeMonth} onChangeMonth={onChangeMonth} align="left" compact />
              <span className="text-xs text-muted">日付をタップして詳細を表示</span>
            </div>
            <div className="calendar-grid">
              {['日', '月', '火', '水', '木', '金', '土'].map((w, idx) => (
                <div
                  key={w}
                  className="text-xs font-semibold"
                  style={{
                    textAlign: 'center',
                    padding: '4px 0',
                    color: idx === 0 ? 'var(--error)' : idx === 6 ? 'var(--link)' : 'var(--muted-foreground)'
                  }}
                >
                  {w}
                </div>
              ))}
            </div>

            <div className="calendar-grid">
              {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                <div key={`empty-${i}`} className="cal-cell is-empty" />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const dateStr = `${activeMonth}-${String(day).padStart(2, '0')}`;
                const info = dayMap.get(dateStr);
                const isSelected = effectiveCalDate === dateStr;
                const isToday = todayStr === dateStr;

                return (
                  <button
                    key={dateStr}
                    type="button"
                    onClick={() => setSelectedDate(dateStr)}
                    className={`cal-cell ${isSelected ? 'is-selected' : ''}`}
                  >
                    <div className="row-between" style={{ width: '100%', gap: 2 }}>
                      <span
                        className={`text-xs font-semibold num ${isToday ? 'tint-primary' : ''}`}
                        style={isToday ? { padding: '1px 6px', borderRadius: 999 } : undefined}
                      >
                        {day}
                      </span>
                      {info && (
                        <span style={{ display: 'inline-flex', gap: 3 }}>
                          {info.expense > 0 && (
                            <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: 'var(--primary)' }} />
                          )}
                          {info.income > 0 && (
                            <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: 'var(--success)' }} />
                          )}
                        </span>
                      )}
                    </div>
                    {info && info.expense > 0 ? (
                      <span className="cal-desktop-amount num text-muted">{formatCompactYen(info.expense)}</span>
                    ) : info && info.income > 0 ? (
                      <span className="cal-desktop-amount num" style={{ color: 'var(--success)' }}>
                        +{formatCompactYen(info.income)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="surface-card stack-sm" style={{ padding: 18 }}>
            <div className="row-between" style={{ paddingBottom: 10, borderBottom: '1px solid var(--card-border)', flexWrap: 'wrap' }}>
              <div>
                <h2 className="text-base font-semibold" style={{ margin: 0 }}>
                  {formatDateJp(effectiveCalDate)} の明細
                </h2>
                <div className="row-wrap text-xs text-muted num" style={{ marginTop: 2, gap: 12 }}>
                  <span>
                    支出: <strong style={{ color: 'var(--foreground)' }}>{formatYen(selCalInfo.expense)}</strong>
                  </span>
                  <span>
                    収入: <strong style={{ color: 'var(--success)' }}>{formatYen(selCalInfo.income)}</strong>
                  </span>
                </div>
              </div>
              <button type="button" onClick={() => onOpenNewForDate(effectiveCalDate)} className="btn-primary text-xs">
                <Icon name="plus" size={14} /> {Number(effectiveCalDate.slice(8))}日に記録
              </button>
            </div>

            {selCalInfo.items.length === 0 ? (
              <p className="text-xs text-muted" style={{ textAlign: 'center', padding: '16px 0', margin: 0 }}>
                この日の取引はありません
              </p>
            ) : (
              <div>{selCalInfo.items.map(renderRow)}</div>
            )}
          </section>
        </>
      )}
    </>
  );
};
