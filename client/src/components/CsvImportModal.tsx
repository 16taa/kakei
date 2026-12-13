import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Category, CsvPreviewItem, PaymentMethodId } from '../types';
import { fileToBase64, formatYen, PAYMENT_METHODS, shiftDateByMonths, shiftMonth } from '../utils';
import { Icon } from './Icons';

interface CsvImportModalProps {
  open: boolean;
  categories: Category[];
  onClose: () => void;
  onCommitted: (insertedCount: number, skippedCount: number) => Promise<void>;
}

type DateMode = 'usage' | 'next_month' | 'fixed_date';

interface EditableRow extends CsvPreviewItem {
  baseMemo: string;
  selected: boolean;
}

function stripUsageNote(memo: string): string {
  return memo.replace(/\s*\(利用日:\s*\d{1,2}\/\d{1,2}\)\s*$/, '').trim();
}

function formatMemoWithUsageDate(baseMemo: string, originalDate: string, append: boolean): string {
  const clean = stripUsageNote(baseMemo);
  if (!append) return clean;
  const [, m, d] = originalDate.split('-').map(Number);
  return `${clean} (利用日: ${m}/${d})`.slice(0, 160);
}

function computeDefaultBillingDate(items: CsvPreviewItem[]): string {
  const latest = items.reduce((max, it) => (it.originalDate > max ? it.originalDate : max), items[0]?.originalDate || '2026-12-01');
  const nextYm = shiftMonth(latest.slice(0, 7), 1);
  return `${nextYm}-27`;
}

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  open,
  categories,
  onClose,
  onCommitted
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [encoding, setEncoding] = useState<string | null>(null);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [dateMode, setDateMode] = useState<DateMode>('usage');
  const [fixedDate, setFixedDate] = useState('');
  const [appendUsageDate, setAppendUsageDate] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('card');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDragOver(false);
    setLoading(false);
    setCommitting(false);
    setEncoding(null);
    setRows([]);
    setDateMode('usage');
    setFixedDate('');
    setAppendUsageDate(false);
    setPaymentMethod('card');
    setErrorMsg(null);
  }, [open]);

  if (!open) return null;

  const applyDateTransform = (
    list: EditableRow[],
    mode: DateMode,
    targetFixedDate: string,
    appendMemo: boolean,
    payMethod: PaymentMethodId
  ): EditableRow[] => {
    return list.map(r => {
      const nextDate =
        mode === 'usage'
          ? r.originalDate
          : mode === 'next_month'
            ? shiftDateByMonths(r.originalDate, 1)
            : targetFixedDate || r.originalDate;
      return {
        ...r,
        date: nextDate,
        paymentMethod: payMethod,
        memo: formatMemoWithUsageDate(r.baseMemo, r.originalDate, mode !== 'usage' && appendMemo)
      };
    });
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await api.previewCsv({ filename: file.name, contentBase64 });
      setEncoding(res.encoding === 'shift_jis' ? 'Shift-JIS' : 'UTF-8');
      const defFixed = computeDefaultBillingDate(res.items);
      setFixedDate(defFixed);
      setDateMode('usage');
      setAppendUsageDate(false);
      setRows(
        res.items.map(item => ({
          ...item,
          baseMemo: stripUsageNote(item.memo),
          paymentMethod,
          selected: !item.isDuplicate
        }))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'CSVの読み込みに失敗しました。');
      setRows([]);
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDateModeChange = (nextMode: DateMode) => {
    const nextAppend = nextMode === 'fixed_date' ? true : nextMode === 'usage' ? false : appendUsageDate;
    setDateMode(nextMode);
    setAppendUsageDate(nextAppend);
    setRows(prev => applyDateTransform(prev, nextMode, fixedDate, nextAppend, paymentMethod));
  };

  const handleFixedDateChange = (nextDate: string) => {
    setFixedDate(nextDate);
    if (dateMode === 'fixed_date') {
      setRows(prev => applyDateTransform(prev, 'fixed_date', nextDate, appendUsageDate, paymentMethod));
    }
  };

  const handleAppendToggle = (checked: boolean) => {
    setAppendUsageDate(checked);
    setRows(prev => applyDateTransform(prev, dateMode, fixedDate, checked, paymentMethod));
  };

  const handlePaymentChange = (nextPay: PaymentMethodId) => {
    setPaymentMethod(nextPay);
    setRows(prev => prev.map(r => ({ ...r, paymentMethod: nextPay })));
  };

  const selectedRows = rows.filter(r => r.selected);
  const duplicateCount = rows.filter(r => r.isDuplicate).length;
  const newCount = rows.length - duplicateCount;

  const handleCommit = async () => {
    if (selectedRows.length === 0) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const payload = selectedRows.map(({ selected: _s, baseMemo: _b, ...item }) => item);
      const res = await api.commitCsv(payload);
      await onCommitted(res.insertedCount, res.skippedCount);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '取り込みに失敗しました。');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div
      className="sheet-overlay"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel is-wide" role="dialog" aria-modal="true" aria-label="CSVインポート">
        <div className="row-between">
          <div>
            <h2 className="text-lg font-bold" style={{ margin: 0 }}>
              CSVインポート
            </h2>
            <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
              明細CSV（Shift-JIS / UTF-8）を自動判別・引き落とし日の調整・重複スキップに対応
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost" aria-label="閉じる">
            <Icon name="close" size={18} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          style={{ display: 'none' }}
          onChange={e => void handleFile(e.target.files?.[0])}
        />

        <div
          className={`dropzone-box ${dragOver ? 'is-dragover' : ''}`}
          onDragOver={e => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => {
            e.preventDefault();
            setDragOver(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
        >
          <span style={{ color: 'var(--primary)' }}>
            <Icon name="card" size={26} />
          </span>
          <div className="text-sm font-semibold">
            {loading ? 'CSVを解析中...' : '明細CSVファイルをドロップ、または選択'}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary text-xs"
          >
            <Icon name="upload" size={14} /> CSVファイルを選択
          </button>
        </div>

        {errorMsg && (
          <div className="tint-error text-xs" style={{ padding: '10px 12px', borderRadius: 12 }}>
            {errorMsg}
          </div>
        )}

        {rows.length > 0 && (
          <>
            <div className="surface-subtle stack-sm" style={{ padding: '12px 14px' }}>
              <div className="row-between" style={{ flexWrap: 'wrap' }}>
                <span className="text-xs font-semibold text-muted">計上日・支払い方法の設定</span>
                <select
                  value={paymentMethod}
                  onChange={e => handlePaymentChange(e.target.value as PaymentMethodId)}
                  className="input-field text-xs"
                  style={{ width: 'auto', minWidth: 150, padding: '5px 10px' }}
                  aria-label="支払い方法"
                >
                  {PAYMENT_METHODS.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <div className="seg-control">
                  <button
                    type="button"
                    onClick={() => handleDateModeChange('usage')}
                    className={`seg-btn ${dateMode === 'usage' ? 'is-active' : ''}`}
                  >
                    利用日のまま
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDateModeChange('next_month')}
                    className={`seg-btn ${dateMode === 'next_month' ? 'is-active' : ''}`}
                  >
                    翌月にずらす
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDateModeChange('fixed_date')}
                    className={`seg-btn ${dateMode === 'fixed_date' ? 'is-active' : ''}`}
                  >
                    引き落とし日を指定
                  </button>
                </div>

                {dateMode === 'fixed_date' && (
                  <input
                    type="date"
                    value={fixedDate}
                    onChange={e => handleFixedDateChange(e.target.value)}
                    className="input-field num text-xs"
                    style={{ width: 'auto', padding: '5px 10px' }}
                    aria-label="引き落とし日"
                  />
                )}
              </div>

              {dateMode !== 'usage' && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={appendUsageDate}
                    onChange={e => handleAppendToggle(e.target.checked)}
                    style={{ width: 15, height: 15, accentColor: 'var(--primary)' }}
                  />
                  <span className="text-xs text-muted">元の利用日をメモに追記する</span>
                </label>
              )}
            </div>

            <div className="surface-subtle row-between" style={{ padding: '10px 14px', flexWrap: 'wrap' }}>
              <div className="row-wrap text-xs num">
                <span>文字コード: <strong>{encoding}</strong></span>
                <span>検出: <strong>{rows.length}件</strong></span>
                <span style={{ color: 'var(--success)' }}>新規: <strong>{newCount}件</strong></span>
                <span className="text-muted">重複候補: <strong>{duplicateCount}件</strong></span>
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  onClick={() => setRows(prev => prev.map(r => ({ ...r, selected: !r.isDuplicate })))}
                  className="btn-ghost text-xs"
                >
                  新規のみ選択
                </button>
                <button
                  type="button"
                  onClick={() => setRows(prev => prev.map(r => ({ ...r, selected: true })))}
                  className="btn-ghost text-xs"
                >
                  全選択
                </button>
              </div>
            </div>

            <div style={{ maxHeight: 280, overflowY: 'auto' }} className="stack-xs">
              {rows.map((r, idx) => {
                const catsForType = categories.filter(c => c.type === r.type);
                const dateChanged = r.date !== r.originalDate;
                return (
                  <div
                    key={r.importHash}
                    className="surface-subtle"
                    style={{
                      padding: '10px 12px',
                      display: 'grid',
                      gridTemplateColumns: 'auto minmax(0, 1fr) auto',
                      gap: 10,
                      alignItems: 'center',
                      opacity: r.selected ? 1 : 0.62
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={r.selected}
                      onChange={e =>
                        setRows(prev =>
                          prev.map((row, i) => (i === idx ? { ...row, selected: e.target.checked } : row))
                        )
                      }
                      aria-label={`${r.memo} を取り込む`}
                      style={{ width: 16, height: 16, accentColor: 'var(--primary)' }}
                    />
                    <div className="stack-xs" style={{ minWidth: 0 }}>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <span className="text-sm font-semibold truncate">{r.memo}</span>
                        {r.isDuplicate && <span className="badge-pill tint-warning">取り込み済</span>}
                      </div>
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <input
                          type="date"
                          value={r.date}
                          onChange={e =>
                            setRows(prev =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, date: e.target.value || row.originalDate } : row
                              )
                            )
                          }
                          className="input-field num text-xs"
                          style={{ width: 'auto', padding: '4px 8px' }}
                          aria-label={`${r.baseMemo} の計上日`}
                        />
                        <select
                          value={r.categoryId}
                          onChange={e =>
                            setRows(prev =>
                              prev.map((row, i) => (i === idx ? { ...row, categoryId: e.target.value } : row))
                            )
                          }
                          className="input-field text-xs"
                          style={{ padding: '4px 8px', width: 'auto', maxWidth: 160 }}
                          aria-label="カテゴリ"
                        >
                          {catsForType.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {dateChanged && (
                          <span className="text-xs text-muted num">利用日: {r.originalDate}</span>
                        )}
                      </div>
                    </div>
                    <div
                      className="text-sm font-bold num"
                      style={{ color: r.type === 'income' ? 'var(--success)' : 'var(--foreground)' }}
                    >
                      {r.type === 'income' ? '+' : '-'}
                      {formatYen(r.amount)}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              disabled={committing || selectedRows.length === 0}
              onClick={() => void handleCommit()}
              className="btn-primary"
              style={{ width: '100%', padding: '12px 16px' }}
            >
              {committing ? 'インポート中...' : `選択した ${selectedRows.length} 件をインポートする`}
            </button>
          </>
        )}
      </div>
    </div>
  );
};
