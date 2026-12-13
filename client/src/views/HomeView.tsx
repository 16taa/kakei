import React from 'react';
import type { Category, RecurringTemplate, Transaction, TxType } from '../types';
import {
  findCategory,
  formatDateJp,
  formatMonthLabel,
  formatShortMonth,
  formatYen,
  getPaymentMeta,
  getTintClassForToken,
  sourceLabel,
  summarizeMonth
} from '../utils';
import { DonutChart } from '../components/DonutChart';
import { Icon } from '../components/Icons';

interface HomeViewProps {
  activeMonth: string;
  categories: Category[];
  transactions: Transaction[];
  recurringTemplates: RecurringTemplate[];
  onOpenNew: (type: TxType) => void;
  onEditTx: (tx: Transaction) => void;
  onOpenReceiptScan: () => void;
  onOpenCsvImport: () => void;
  onBookRecurring: (tpl: RecurringTemplate) => Promise<void>;
  onFilterCategory: (catId: string) => void;
  onGoHistory: () => void;
  onGoAnalytics: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  activeMonth,
  categories,
  transactions,
  recurringTemplates,
  onOpenNew,
  onEditTx,
  onOpenReceiptScan,
  onOpenCsvImport,
  onBookRecurring,
  onFilterCategory,
  onGoHistory,
  onGoAnalytics
}) => {
  const summary = summarizeMonth(transactions, activeMonth);
  const totalBudget = categories
    .filter(c => c.type === 'expense')
    .reduce((sum, c) => sum + (Number(c.monthlyBudget) || 0), 0);

  const usedPct = totalBudget > 0 ? Math.round((summary.expense / totalBudget) * 100) : 0;
  const barPct = Math.min(usedPct, 100);
  const remaining = totalBudget - summary.expense;
  const meterColor = usedPct > 100 ? 'var(--error)' : usedPct >= 80 ? 'var(--warning)' : 'var(--primary)';
  const statusTint = usedPct > 100 ? 'tint-error' : usedPct >= 80 ? 'tint-warning' : 'tint-primary';

  const recentTxs = summary.txs.slice(0, 7);

  return (
    <>
      <section className="surface-card stack-md" style={{ padding: 22 }}>
        <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div>
            <div className="text-xs font-semibold text-muted">{formatMonthLabel(activeMonth)}の収支バランス</div>
            <div
              id="hero-net-balance"
              className="text-3xl font-bold num"
              style={{
                marginTop: 4,
                color: summary.net >= 0 ? 'var(--foreground)' : 'var(--error)'
              }}
            >
              {formatYen(summary.net, true)}
            </div>
          </div>

          <div className="row-wrap">
            <button type="button" onClick={() => onOpenNew('expense')} className="btn-primary text-xs">
              <Icon name="plus" size={15} /> 支出を記録
            </button>
            <button type="button" onClick={() => onOpenNew('income')} className="btn-secondary text-xs">
              + 収入
            </button>
            <button type="button" onClick={onOpenReceiptScan} className="btn-secondary text-xs">
              <Icon name="camera" size={15} /> レシート
            </button>
            <button type="button" onClick={onOpenCsvImport} className="btn-secondary text-xs">
              <Icon name="card" size={15} /> CSV取込
            </button>
          </div>
        </div>

        <div className="two-col-grid" style={{ gap: 12 }}>
          <div className="surface-subtle row-between" style={{ padding: '12px 16px' }}>
            <span className="text-xs text-muted">今月の収入</span>
            <span id="hero-income-total" className="text-lg font-bold num" style={{ color: 'var(--success)' }}>
              {formatYen(summary.income)}
            </span>
          </div>
          <div className="surface-subtle row-between" style={{ padding: '12px 16px' }}>
            <span className="text-xs text-muted">今月の支出</span>
            <span id="hero-expense-total" className="text-lg font-bold num">
              {formatYen(summary.expense)}
            </span>
          </div>
        </div>

        {totalBudget > 0 && (
          <div className="stack-xs">
            <div className="row-between text-xs" style={{ flexWrap: 'wrap' }}>
              <span className="text-muted num">
                月間予算 {formatYen(totalBudget)} の <strong style={{ color: 'var(--foreground)' }}>{usedPct}%</strong> 使用
              </span>
              <span className={`badge-pill num ${statusTint}`}>
                {remaining >= 0 ? `残り ${formatYen(remaining)}` : `${formatYen(Math.abs(remaining))} 超過`}
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${barPct}%`, backgroundColor: meterColor }} />
            </div>
          </div>
        )}
      </section>

      <div className="home-grid">
        <div className="stack-lg" style={{ minWidth: 0 }}>
          <DonutChart
            categories={categories}
            byCategory={summary.byCat}
            totalExpense={summary.expense}
            onSelectCategory={onFilterCategory}
            onOpenAnalytics={onGoAnalytics}
          />

          <section className="surface-card stack-sm" style={{ padding: 20 }}>
            <div className="row-between">
              <div>
                <h2 className="text-base font-semibold" style={{ margin: 0 }}>
                  固定費・定期収支
                </h2>
                <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
                  ワンタップで{formatShortMonth(activeMonth)}分に反映
                </p>
              </div>
              <button type="button" onClick={onGoAnalytics} className="btn-ghost text-xs font-semibold">
                編集・管理
              </button>
            </div>

            {recurringTemplates.length === 0 ? (
              <div className="text-xs text-muted" style={{ padding: '12px 0' }}>
                固定費テンプレートは「分析・予算」から追加できます
              </div>
            ) : (
              <div>
                {recurringTemplates.map((tpl, idx) => {
                  const cat = findCategory(categories, tpl.categoryId);
                  const booked = summary.txs.some(
                    tx => tx.recurringId === tpl.id || (tx.memo.includes(tpl.memo) && tx.amount === tpl.amount)
                  );
                  return (
                    <div
                      key={tpl.id}
                      className="row-between"
                      style={{
                        padding: '10px 0',
                        borderBottom: idx === recurringTemplates.length - 1 ? 'none' : '1px solid var(--card-border)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <span className={`icon-box ${getTintClassForToken(cat.colorToken)}`} style={{ width: 36, height: 36 }}>
                          <Icon name={cat.icon} size={16} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="text-sm font-semibold truncate">{tpl.memo}</div>
                          <div className="text-xs text-muted num">
                            毎月{tpl.dayOfMonth}日 · {formatYen(tpl.amount)}
                          </div>
                        </div>
                      </div>
                      {booked ? (
                        <span className="badge-pill tint-success">計上済</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onBookRecurring(tpl)}
                          className="btn-secondary text-xs"
                          style={{ padding: '6px 12px', flexShrink: 0 }}
                        >
                          + 計上
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section className="surface-card stack-sm" style={{ padding: 20, minWidth: 0 }}>
          <div className="row-between">
            <h2 className="text-base font-semibold" style={{ margin: 0 }}>
              最近の取引
            </h2>
            <button type="button" onClick={onGoHistory} className="btn-ghost text-xs font-semibold">
              すべて見る ({summary.txs.length})
            </button>
          </div>

          {recentTxs.length === 0 ? (
            <div className="stack-sm" style={{ padding: '28px 0', alignItems: 'center', textAlign: 'center' }}>
              <p className="text-sm text-muted" style={{ margin: 0 }}>
                {formatMonthLabel(activeMonth)}の記録はまだありません
              </p>
              <button type="button" onClick={() => onOpenNew('expense')} className="btn-primary text-xs">
                最初の記録を追加
              </button>
            </div>
          ) : (
            <div className="stack-xs">
              {recentTxs.map(tx => {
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
                          {cat.name} · {pay.short} · {formatDateJp(tx.date)}
                        </div>
                      </div>
                    </div>
                    <div
                      className="text-sm font-bold num"
                      style={{
                        flexShrink: 0,
                        color: isInc ? 'var(--success)' : 'var(--foreground)'
                      }}
                    >
                      {isInc ? '+' : '-'}
                      {formatYen(tx.amount)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </>
  );
};
