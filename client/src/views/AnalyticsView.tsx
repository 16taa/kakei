import React, { useState } from 'react';
import type { Category, PaymentMethodId, RecurringTemplate, Transaction, TxType } from '../types';
import {
  findCategory,
  formatMonthLabel,
  formatYen,
  getTintClassForToken,
  PAYMENT_METHODS,
  summarizeMonth
} from '../utils';
import { TrendChart } from '../components/TrendChart';
import { Icon } from '../components/Icons';

interface AnalyticsViewProps {
  activeMonth: string;
  categories: Category[];
  transactions: Transaction[];
  recurringTemplates: RecurringTemplate[];
  onUpdateBudget: (catId: string, budget: number) => Promise<void>;
  onCreateCategory: (payload: { type: TxType; name: string; monthlyBudget: number }) => Promise<void>;
  onCreateRecurring: (payload: {
    type: TxType;
    categoryId: string;
    amount: number;
    paymentMethod: PaymentMethodId;
    memo: string;
    dayOfMonth: number;
  }) => Promise<void>;
  onUpdateRecurring: (
    id: string,
    payload: {
      type: TxType;
      categoryId: string;
      amount: number;
      paymentMethod: PaymentMethodId;
      memo: string;
      dayOfMonth: number;
    }
  ) => Promise<void>;
  onDeleteRecurring: (id: string) => Promise<void>;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  activeMonth,
  categories,
  transactions,
  recurringTemplates,
  onUpdateBudget,
  onCreateCategory,
  onCreateRecurring,
  onUpdateRecurring,
  onDeleteRecurring
}) => {
  const [editingCat, setEditingCat] = useState<string | null>(null);
  const [editingBudgetVal, setEditingBudgetVal] = useState('');

  const [showAddCat, setShowAddCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatBudget, setNewCatBudget] = useState('15000');

  const [showAddRec, setShowAddRec] = useState(false);
  const [recType, setRecType] = useState<TxType>('expense');
  const [recCat, setRecCat] = useState('fixed');
  const [recMemo, setRecMemo] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recPay, setRecPay] = useState<PaymentMethodId>('card');
  const [recDay, setRecDay] = useState('25');

  const [editingRecId, setEditingRecId] = useState<string | null>(null);
  const [editRecType, setEditRecType] = useState<TxType>('expense');
  const [editRecCat, setEditRecCat] = useState('fixed');
  const [editRecMemo, setEditRecMemo] = useState('');
  const [editRecAmount, setEditRecAmount] = useState('');
  const [editRecPay, setEditRecPay] = useState<PaymentMethodId>('card');
  const [editRecDay, setEditRecDay] = useState('25');
  const [savingRec, setSavingRec] = useState(false);

  const summary = summarizeMonth(transactions, activeMonth);
  const expenseCats = categories.filter(c => c.type === 'expense');
  const totalBudget = expenseCats.reduce((sum, c) => sum + (Number(c.monthlyBudget) || 0), 0);

  const handleBudgetSave = async (catId: string) => {
    const val = Math.max(0, Math.round(Number(editingBudgetVal) || 0));
    await onUpdateBudget(catId, val);
    setEditingCat(null);
  };

  const handleAddCatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await onCreateCategory({
      type: 'expense',
      name: newCatName.trim(),
      monthlyBudget: Math.max(0, Math.round(Number(newCatBudget) || 0))
    });
    setNewCatName('');
    setNewCatBudget('15000');
    setShowAddCat(false);
  };

  const handleAddRecSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Math.round(Number(recAmount) || 0);
    const day = Math.min(31, Math.max(1, Math.round(Number(recDay) || 1)));
    if (!recMemo.trim() || amount <= 0) return;
    await onCreateRecurring({
      type: recType,
      categoryId: recCat,
      amount,
      paymentMethod: recPay,
      memo: recMemo.trim(),
      dayOfMonth: day
    });
    setRecMemo('');
    setRecAmount('');
    setShowAddRec(false);
  };

  const startEditRec = (tpl: RecurringTemplate) => {
    setEditingRecId(tpl.id);
    setEditRecType(tpl.type);
    setEditRecCat(tpl.categoryId);
    setEditRecMemo(tpl.memo);
    setEditRecAmount(String(tpl.amount));
    setEditRecPay(tpl.paymentMethod);
    setEditRecDay(String(tpl.dayOfMonth));
  };

  const handleEditRecSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecId) return;
    const amount = Math.round(Number(editRecAmount) || 0);
    const day = Math.min(31, Math.max(1, Math.round(Number(editRecDay) || 1)));
    if (!editRecMemo.trim() || amount <= 0) return;
    setSavingRec(true);
    try {
      await onUpdateRecurring(editingRecId, {
        type: editRecType,
        categoryId: editRecCat,
        amount,
        paymentMethod: editRecPay,
        memo: editRecMemo.trim(),
        dayOfMonth: day
      });
      setEditingRecId(null);
    } finally {
      setSavingRec(false);
    }
  };

  return (
    <>
      <TrendChart transactions={transactions} activeMonth={activeMonth} />

      <section className="surface-card stack-md" style={{ padding: 20 }}>
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="text-base font-semibold" style={{ margin: 0 }}>
              {formatMonthLabel(activeMonth)} カテゴリ別予算
            </h2>
            <p className="text-xs text-muted num" style={{ margin: '2px 0 0' }}>
              総予算: {formatYen(totalBudget)}
            </p>
          </div>
          <button type="button" onClick={() => setShowAddCat(v => !v)} className="btn-secondary text-xs">
            <Icon name="plus" size={14} /> カテゴリ追加
          </button>
        </div>

        {showAddCat && (
          <form onSubmit={e => void handleAddCatSubmit(e)} className="surface-subtle row-wrap" style={{ padding: 12 }}>
            <input
              type="text"
              required
              value={newCatName}
              onChange={e => setNewCatName(e.target.value)}
              placeholder="新しい支出カテゴリ名"
              className="input-field"
              style={{ flex: 1, minWidth: 160 }}
            />
            <input
              type="number"
              min={0}
              step={1000}
              value={newCatBudget}
              onChange={e => setNewCatBudget(e.target.value)}
              placeholder="月間予算"
              className="input-field num"
              style={{ width: 130 }}
            />
            <button type="submit" className="btn-primary text-xs">
              追加
            </button>
          </form>
        )}

        <div className="two-col-grid" style={{ gap: 12 }}>
          {expenseCats.map(cat => {
            const spent = summary.byCat[cat.id] || 0;
            const budget = Number(cat.monthlyBudget) || 0;
            const pct = budget > 0 ? Math.round((spent / budget) * 100) : 0;
            const barW = Math.min(pct, 100);
            const over = budget > 0 && spent > budget;
            const fillCol = over ? 'var(--error)' : pct >= 80 ? 'var(--warning)' : `var(${cat.colorToken})`;
            const isEditing = editingCat === cat.id;

            return (
              <div key={cat.id} className="surface-subtle stack-xs" style={{ padding: 14 }}>
                <div className="row-between">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className={`icon-box ${getTintClassForToken(cat.colorToken)}`} style={{ width: 32, height: 32, borderRadius: 10 }}>
                      <Icon name={cat.icon} size={15} />
                    </span>
                    <div>
                      <div className="text-sm font-semibold">{cat.name}</div>
                      <div className="text-xs text-muted num">
                        使用 {formatYen(spent)} / 予算 {formatYen(budget)}
                      </div>
                    </div>
                  </div>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <span className={`badge-pill num ${over ? 'tint-error' : pct >= 80 ? 'tint-warning' : 'tint-muted'}`}>
                      {pct}%
                    </span>
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCat(cat.id);
                          setEditingBudgetVal(String(budget));
                        }}
                        className="btn-ghost text-xs"
                      >
                        編集
                      </button>
                    )}
                  </div>
                </div>

                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${barW}%`, backgroundColor: fillCol }} />
                </div>

                {isEditing ? (
                  <div className="row-wrap" style={{ paddingTop: 4 }}>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={editingBudgetVal}
                      onChange={e => setEditingBudgetVal(e.target.value)}
                      className="input-field num"
                      style={{ maxWidth: 150 }}
                      aria-label={`${cat.name}の予算金額`}
                    />
                    <button type="button" onClick={() => void handleBudgetSave(cat.id)} className="btn-primary text-xs">
                      保存
                    </button>
                    <button type="button" onClick={() => setEditingCat(null)} className="btn-secondary text-xs">
                      キャンセル
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-muted num">
                    {over ? (
                      <span style={{ color: 'var(--error)' }}>予算を {formatYen(spent - budget)} 超過しています</span>
                    ) : (
                      `残り ${formatYen(Math.max(0, budget - spent))}`
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="surface-card stack-sm" style={{ padding: 20 }}>
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 className="text-base font-semibold" style={{ margin: 0 }}>
              固定費・定期収支テンプレート
            </h2>
            <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
              ホーム画面から毎月ワンタップで計上できます
            </p>
          </div>
          <button type="button" onClick={() => setShowAddRec(v => !v)} className="btn-secondary text-xs">
            <Icon name="plus" size={14} /> テンプレート追加
          </button>
        </div>

        {showAddRec && (
          <form onSubmit={e => void handleAddRecSubmit(e)} className="surface-subtle stack-sm" style={{ padding: 14 }}>
            <div className="row-wrap">
              <div className="seg-control">
                <button
                  type="button"
                  onClick={() => {
                    setRecType('expense');
                    setRecCat('fixed');
                  }}
                  className={`seg-btn ${recType === 'expense' ? 'is-active' : ''}`}
                >
                  支出
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRecType('income');
                    setRecCat('salary');
                  }}
                  className={`seg-btn ${recType === 'income' ? 'is-active' : ''}`}
                >
                  収入
                </button>
              </div>
              <input
                type="text"
                required
                value={recMemo}
                onChange={e => setRecMemo(e.target.value)}
                placeholder="項目名（例: 家賃、ジム）"
                className="input-field"
                style={{ flex: 1, minWidth: 160 }}
              />
              <input
                type="number"
                required
                min={1}
                value={recAmount}
                onChange={e => setRecAmount(e.target.value)}
                placeholder="金額"
                className="input-field num"
                style={{ width: 120 }}
              />
            </div>
            <div className="row-wrap">
              <select value={recCat} onChange={e => setRecCat(e.target.value)} className="input-field" style={{ maxWidth: 180 }}>
                {categories
                  .filter(c => c.type === recType)
                  .map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <select
                value={recPay}
                onChange={e => setRecPay(e.target.value as PaymentMethodId)}
                className="input-field"
                style={{ maxWidth: 180 }}
              >
                {PAYMENT_METHODS.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={31}
                value={recDay}
                onChange={e => setRecDay(e.target.value)}
                className="input-field num"
                style={{ width: 90 }}
                aria-label="毎月の計上日"
              />
              <span className="text-xs text-muted">日</span>
              <button type="submit" className="btn-primary text-xs">
                保存
              </button>
            </div>
          </form>
        )}

        <div className="stack-xs">
          {recurringTemplates.map(tpl => {
            const cat = findCategory(categories, tpl.categoryId);
            const isEditing = editingRecId === tpl.id;
            if (isEditing) {
              return (
                <form
                  key={tpl.id}
                  onSubmit={e => void handleEditRecSubmit(e)}
                  className="surface-subtle stack-sm"
                  style={{ padding: 14 }}
                >
                  <div className="row-wrap">
                    <div className="seg-control">
                      <button
                        type="button"
                        onClick={() => {
                          setEditRecType('expense');
                          const firstExp = categories.find(c => c.type === 'expense')?.id || 'fixed';
                          if (categories.find(c => c.id === editRecCat)?.type !== 'expense') {
                            setEditRecCat(firstExp);
                          }
                        }}
                        className={`seg-btn ${editRecType === 'expense' ? 'is-active' : ''}`}
                      >
                        支出
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditRecType('income');
                          const firstInc = categories.find(c => c.type === 'income')?.id || 'salary';
                          if (categories.find(c => c.id === editRecCat)?.type !== 'income') {
                            setEditRecCat(firstInc);
                          }
                        }}
                        className={`seg-btn ${editRecType === 'income' ? 'is-active' : ''}`}
                      >
                        収入
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={editRecMemo}
                      onChange={e => setEditRecMemo(e.target.value)}
                      placeholder="項目名"
                      aria-label="テンプレート項目名"
                      className="input-field"
                      style={{ flex: 1, minWidth: 160 }}
                    />
                    <input
                      type="number"
                      required
                      min={1}
                      value={editRecAmount}
                      onChange={e => setEditRecAmount(e.target.value)}
                      placeholder="金額"
                      aria-label="テンプレート金額"
                      className="input-field num"
                      style={{ width: 120 }}
                    />
                  </div>
                  <div className="row-wrap">
                    <select
                      value={editRecCat}
                      onChange={e => setEditRecCat(e.target.value)}
                      aria-label="テンプレートカテゴリ"
                      className="input-field"
                      style={{ maxWidth: 180 }}
                    >
                      {categories
                        .filter(c => c.type === editRecType)
                        .map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    <select
                      value={editRecPay}
                      onChange={e => setEditRecPay(e.target.value as PaymentMethodId)}
                      aria-label="テンプレート支払い方法"
                      className="input-field"
                      style={{ maxWidth: 180 }}
                    >
                      {PAYMENT_METHODS.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={editRecDay}
                      onChange={e => setEditRecDay(e.target.value)}
                      className="input-field num"
                      style={{ width: 90 }}
                      aria-label="編集中の毎月の計上日"
                    />
                    <span className="text-xs text-muted">日</span>
                    <button type="submit" disabled={savingRec} className="btn-primary text-xs">
                      {savingRec ? '保存中...' : '保存'}
                    </button>
                    <button type="button" onClick={() => setEditingRecId(null)} className="btn-secondary text-xs">
                      キャンセル
                    </button>
                  </div>
                </form>
              );
            }

            return (
              <div key={tpl.id} className="surface-subtle row-between" style={{ padding: '10px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className={`icon-box ${getTintClassForToken(cat.colorToken)}`} style={{ width: 32, height: 32 }}>
                    <Icon name={cat.icon} size={15} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="text-sm font-semibold truncate">{tpl.memo}</div>
                    <div className="text-xs text-muted num">
                      毎月{tpl.dayOfMonth}日 · {cat.name} · {formatYen(tpl.amount)}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => startEditRec(tpl)}
                    className="btn-ghost text-xs font-semibold"
                    aria-label={`${tpl.memo}を編集`}
                  >
                    編集
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteRecurring(tpl.id)}
                    className="btn-ghost text-xs"
                    style={{ color: 'var(--error)' }}
                    aria-label={`${tpl.memo}を削除`}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
};
