import React, { useEffect, useRef, useState } from 'react';
import type { Category, PaymentMethodId, Transaction, TxType } from '../types';
import {
  getTodayJst,
  getYesterdayJst,
  getTintClassForToken,
  parsePastedAmount,
  PAYMENT_METHODS
} from '../utils';
import { Icon } from './Icons';

export interface EntryDraft {
  editId: string | null;
  type: TxType;
  amountStr: string;
  categoryId: string;
  date: string;
  paymentMethod: PaymentMethodId;
  memo: string;
  source: 'manual' | 'receipt' | 'csv_import' | 'rakuten_csv' | 'recurring';
}

interface EntrySheetProps {
  open: boolean;
  initialDraft: EntryDraft;
  categories: Category[];
  onClose: () => void;
  onOpenReceiptScan: () => void;
  onSave: (payload: {
    editId: string | null;
    type: TxType;
    amount: number;
    categoryId: string;
    date: string;
    paymentMethod: PaymentMethodId;
    memo: string;
    source: 'manual' | 'receipt' | 'csv_import' | 'rakuten_csv' | 'recurring';
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function buildDraftFromTx(tx: Transaction): EntryDraft {
  return {
    editId: tx.id,
    type: tx.type,
    amountStr: String(tx.amount),
    categoryId: tx.categoryId,
    date: tx.date,
    paymentMethod: tx.paymentMethod,
    memo: tx.memo,
    source: (tx.source as EntryDraft['source']) || 'manual'
  };
}

export const EntrySheet: React.FC<EntrySheetProps> = ({
  open,
  initialDraft,
  categories,
  onClose,
  onOpenReceiptScan,
  onSave,
  onDelete
}) => {
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const [type, setType] = useState<TxType>(initialDraft.type);
  const [amountStr, setAmountStr] = useState(initialDraft.amountStr);
  const [categoryId, setCategoryId] = useState(initialDraft.categoryId);
  const [date, setDate] = useState(initialDraft.date);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>(initialDraft.paymentMethod);
  const [memo, setMemo] = useState(initialDraft.memo);
  const [source, setSource] = useState<EntryDraft['source']>(initialDraft.source);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType(initialDraft.type);
    setAmountStr(initialDraft.amountStr);
    setCategoryId(initialDraft.categoryId);
    setDate(initialDraft.date);
    setPaymentMethod(initialDraft.paymentMethod);
    setMemo(initialDraft.memo);
    setSource(initialDraft.source);
    setErrorMsg(null);
    setSubmitting(false);
  }, [open, initialDraft]);

  const applyKey = (key: string) => {
    setErrorMsg(null);
    setAmountStr(prev => {
      let cur = prev || '0';
      if (key === 'clear') cur = '0';
      else if (key === 'backspace') cur = cur.length > 1 ? cur.slice(0, -1) : '0';
      else if (key === '+1000') cur = String((Number(cur) || 0) + 1000);
      else if (key === '00') cur = cur === '0' ? '0' : cur + '00';
      else if (/^[0-9]$/.test(key)) cur = cur === '0' ? key : cur + key;
      return cur.length > 8 ? cur.slice(0, 8) : cur;
    });
  };

  const applyPastedText = (text: string): boolean => {
    const parsed = parsePastedAmount(text);
    if (parsed === null) {
      setErrorMsg('貼り付けた内容から金額を読み取れませんでした。');
      return false;
    }
    setAmountStr(parsed);
    setErrorMsg(null);
    return true;
  };

  const handleAmountInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (!val.replace(/[¥￥,\s]/g, '')) {
      setAmountStr('0');
      setErrorMsg(null);
      return;
    }
    const parsed = parsePastedAmount(val);
    if (parsed !== null) {
      setAmountStr(parsed);
      setErrorMsg(null);
    }
  };

  const handleAmountPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    e.preventDefault();
    applyPastedText(text);
  };

  const handlePasteButton = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        amountInputRef.current?.focus();
        amountInputRef.current?.select();
        setErrorMsg('金額欄を長押し、または Ctrl+V / ⌘V で貼り付けてください。');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setErrorMsg('クリップボードにテキストがありません。');
        return;
      }
      applyPastedText(text);
    } catch {
      amountInputRef.current?.focus();
      amountInputRef.current?.select();
      setErrorMsg('クリップボードの読み取りが許可されませんでした。金額欄で直接貼り付けてください。');
    }
  };

  const handleSave = async () => {
    const amount = Number(amountStr) || 0;
    if (amount <= 0) {
      setErrorMsg('1円以上の金額を入力してください。');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onSave({
        editId: initialDraft.editId,
        type,
        amount,
        categoryId,
        date,
        paymentMethod,
        memo: memo.trim(),
        source
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存に失敗しました。');
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        applyKey(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        applyKey('backspace');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        void handleSave();
      }
    };
    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target === amountInputRef.current) return;
      const tag = target?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || target?.isContentEditable) return;
      const text = e.clipboardData?.getData('text') || '';
      if (!text) return;
      e.preventDefault();
      applyPastedText(text);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onWindowPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onWindowPaste);
    };
  });

  if (!open) return null;

  const filteredCats = categories.filter(c => c.type === type);
  const todayStr = getTodayJst();
  const yesterdayStr = getYesterdayJst();
  const formattedAmt = (Number(amountStr) || 0).toLocaleString('ja-JP');

  const handleTypeSwitch = (nextType: TxType) => {
    setType(nextType);
    const first = categories.find(c => c.type === nextType);
    if (first) setCategoryId(first.id);
    if (!initialDraft.editId && nextType === 'income' && paymentMethod === 'card') {
      setPaymentMethod('bank');
    }
  };

  return (
    <div
      className="sheet-overlay"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="収支の記録">
        <div className="row-between">
          <div className="seg-control">
            <button
              type="button"
              onClick={() => handleTypeSwitch('expense')}
              className={`seg-btn ${type === 'expense' ? 'is-active' : ''}`}
            >
              支出
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('income')}
              className={`seg-btn ${type === 'income' ? 'is-active' : ''}`}
            >
              収入
            </button>
          </div>

          <div className="row-wrap" style={{ gap: 4 }}>
            {!initialDraft.editId && (
              <button type="button" onClick={onOpenReceiptScan} className="btn-secondary text-xs" style={{ padding: '6px 10px' }}>
                <Icon name="camera" size={14} /> レシート読込
              </button>
            )}
            {initialDraft.editId && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void onDelete(initialDraft.editId!)}
                className="btn-ghost text-xs"
                style={{ color: 'var(--error)' }}
              >
                <Icon name="trash" size={15} /> 削除
              </button>
            )}
            <button type="button" onClick={onClose} className="btn-ghost" aria-label="閉じる">
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>

        <div
          className="surface-subtle amount-box row-between"
          style={{ padding: '10px 14px', alignItems: 'center', gap: 10 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <span className="text-xs text-muted font-semibold">金額</span>
            <button
              type="button"
              onClick={() => void handlePasteButton()}
              className="btn-secondary text-xs"
              style={{ padding: '4px 9px', borderRadius: 8 }}
              title="クリップボードから金額を貼り付け"
              aria-label="クリップボードから金額を貼り付け"
            >
              <Icon name="clipboard" size={13} /> 貼付
            </button>
          </div>
          <input
            ref={amountInputRef}
            id="entry-amount-display"
            type="text"
            inputMode="numeric"
            value={`¥${formattedAmt}`}
            onChange={handleAmountInputChange}
            onPaste={handleAmountPaste}
            onFocus={e => e.currentTarget.select()}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleSave();
              }
            }}
            aria-label="金額"
            className="amount-inline-input font-bold num"
            style={{
              flex: 1,
              color: type === 'income' ? 'var(--success)' : 'var(--foreground)'
            }}
          />
        </div>

        <div className="keypad-grid">
          {['7', '8', '9', 'backspace', '4', '5', '6', 'clear', '1', '2', '3', '00', '0', '+1000'].map(k => {
            if (k === 'backspace') {
              return (
                <button key={k} type="button" onClick={() => applyKey('backspace')} className="keypad-btn" aria-label="1文字削除">
                  <Icon name="backspace" size={18} />
                </button>
              );
            }
            if (k === 'clear') {
              return (
                <button key={k} type="button" onClick={() => applyKey('clear')} className="keypad-btn text-sm text-muted">
                  C
                </button>
              );
            }
            if (k === '+1000') {
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => applyKey('+1000')}
                  className="keypad-btn text-xs font-semibold tint-primary"
                  style={{ gridColumn: 'span 3', border: 'none' }}
                >
                  +¥1,000
                </button>
              );
            }
            return (
              <button key={k} type="button" onClick={() => applyKey(k)} className="keypad-btn num">
                {k}
              </button>
            );
          })}
        </div>

        <div className="stack-xs">
          <span className="text-xs font-semibold text-muted">カテゴリ</span>
          <div className="row-wrap">
            {filteredCats.map(c => {
              const active = categoryId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryId(c.id)}
                  className={`chip-btn ${active ? `is-active ${getTintClassForToken(c.colorToken)}` : ''}`}
                >
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 999,
                      backgroundColor: `var(${c.colorToken})`
                    }}
                  />
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="two-col-grid" style={{ gap: 12 }}>
          <div className="stack-xs">
            <div className="row-between">
              <span className="text-xs font-semibold text-muted">日付</span>
              <div className="row-wrap" style={{ gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setDate(todayStr)}
                  className={`chip-btn ${date === todayStr ? 'is-active tint-primary' : ''}`}
                  style={{ padding: '2px 8px' }}
                >
                  今日
                </button>
                <button
                  type="button"
                  onClick={() => setDate(yesterdayStr)}
                  className={`chip-btn ${date === yesterdayStr ? 'is-active tint-primary' : ''}`}
                  style={{ padding: '2px 8px' }}
                >
                  昨日
                </button>
              </div>
            </div>
            <input
              type="date"
              value={date}
              onChange={e => setDate(e.target.value || todayStr)}
              className="input-field num"
              aria-label="取引日付"
            />
          </div>

          <div className="stack-xs">
            <span className="text-xs font-semibold text-muted">メモ・店名</span>
            <input
              type="text"
              value={memo}
              onChange={e => setMemo(e.target.value)}
              placeholder="例: オーケーストア、カフェ"
              className="input-field"
            />
          </div>
        </div>

        <div className="stack-xs">
          <span className="text-xs font-semibold text-muted">支払い方法</span>
          <div className="row-wrap">
            {PAYMENT_METHODS.map(p => {
              const active = paymentMethod === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPaymentMethod(p.id)}
                  className={`chip-btn ${active ? 'is-active tint-primary' : ''}`}
                >
                  {p.short}
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div className="tint-error text-xs" style={{ padding: '8px 12px', borderRadius: 10 }}>
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSave()}
          className="btn-primary"
          style={{ width: '100%', padding: '12px 16px' }}
        >
          {submitting ? '保存中...' : initialDraft.editId ? '変更を保存する' : '記録を保存する'}
        </button>
      </div>
    </div>
  );
};
