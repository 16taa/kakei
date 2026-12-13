import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Category, RakutenPreviewItem } from '../types';
import { fileToBase64, formatYen } from '../utils';
import { Icon } from './Icons';

interface RakutenImportModalProps {
  open: boolean;
  categories: Category[];
  onClose: () => void;
  onCommitted: (insertedCount: number, skippedCount: number) => Promise<void>;
}

interface EditableRow extends RakutenPreviewItem {
  selected: boolean;
}

export const RakutenImportModal: React.FC<RakutenImportModalProps> = ({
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDragOver(false);
    setLoading(false);
    setCommitting(false);
    setEncoding(null);
    setRows([]);
    setErrorMsg(null);
  }, [open]);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await api.previewRakutenCsv({ filename: file.name, contentBase64 });
      setEncoding(res.encoding === 'shift_jis' ? 'Shift-JIS' : 'UTF-8');
      setRows(res.items.map(item => ({ ...item, selected: !item.isDuplicate })));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'CSVの読み込みに失敗しました。');
      setRows([]);
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const selectedRows = rows.filter(r => r.selected);
  const duplicateCount = rows.filter(r => r.isDuplicate).length;
  const newCount = rows.length - duplicateCount;

  const handleCommit = async () => {
    if (selectedRows.length === 0) return;
    setCommitting(true);
    setErrorMsg(null);
    try {
      const payload = selectedRows.map(({ selected: _s, ...item }) => item);
      const res = await api.commitRakutenCsv(payload);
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
      <div className="sheet-panel is-wide" role="dialog" aria-modal="true" aria-label="楽天カードCSVインポート">
        <div className="row-between">
          <div>
            <h2 className="text-lg font-bold" style={{ margin: 0 }}>
              楽天カード CSVインポート
            </h2>
            <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
              楽天e-NAVI の明細CSV（Shift-JIS / UTF-8）を自動判別・重複スキップします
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
            {loading ? 'CSVを解析中...' : '楽天e-NAVIのCSVファイルをドロップ、または選択'}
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

            <div style={{ maxHeight: 300, overflowY: 'auto' }} className="stack-xs">
              {rows.map((r, idx) => {
                const catsForType = categories.filter(c => c.type === r.type);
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
                        <span className="text-xs text-muted num">{r.date}</span>
                        <span className="text-sm font-semibold truncate">{r.memo}</span>
                        {r.isDuplicate && <span className="badge-pill tint-warning">取り込み済</span>}
                      </div>
                      <select
                        value={r.categoryId}
                        onChange={e =>
                          setRows(prev =>
                            prev.map((row, i) => (i === idx ? { ...row, categoryId: e.target.value } : row))
                          )
                        }
                        className="input-field text-xs"
                        style={{ padding: '4px 8px', maxWidth: 180 }}
                        aria-label="カテゴリ"
                      >
                        {catsForType.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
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
