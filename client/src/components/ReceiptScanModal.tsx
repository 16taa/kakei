import React, { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import type { Category, PaymentMethodId, ReceiptScanResult } from '../types';
import { compressReceiptImage, findCategory, formatDateJp, formatYen, getPaymentMeta } from '../utils';
import { Icon } from './Icons';

interface ReceiptScanModalProps {
  open: boolean;
  categories: Category[];
  geminiConfigured: boolean;
  onClose: () => void;
  onGoToSettings: () => void;
  onApplyToEntry: (result: ReceiptScanResult) => void;
  onSaveDirect: (result: ReceiptScanResult) => Promise<void>;
}

export const ReceiptScanModal: React.FC<ReceiptScanModalProps> = ({
  open,
  categories,
  geminiConfigured,
  onClose,
  onGoToSettings,
  onApplyToEntry,
  onSaveDirect
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ReceiptScanResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [needsConfig, setNeedsConfig] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPreviewUrl(null);
    setScanning(false);
    setSaving(false);
    setResult(null);
    setErrorMsg(null);
    setNeedsConfig(false);
  }, [open]);

  if (!open) return null;

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setNeedsConfig(false);
    setResult(null);
    setScanning(true);

    try {
      const compressed = await compressReceiptImage(file);
      setPreviewUrl(compressed.previewUrl);

      const res = await api.scanReceipt({
        mimeType: compressed.mimeType,
        imageBase64: compressed.imageBase64
      });
      setResult(res.receipt);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GEMINI_NOT_CONFIGURED') {
        setNeedsConfig(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'レシート解析に失敗しました。');
    } finally {
      setScanning(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveNow = async () => {
    if (!result) return;
    setSaving(true);
    try {
      await onSaveDirect(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存に失敗しました。');
      setSaving(false);
    }
  };

  const catMeta = result ? findCategory(categories, result.categoryId) : null;

  return (
    <div
      className="sheet-overlay"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="カメラでレシート読み込み">
        <div className="row-between">
          <div>
            <h2 className="text-lg font-bold" style={{ margin: 0 }}>
              レシート読み込み
            </h2>
            <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
              画像は解析のみに使用し、サーバーには保存しません
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost" aria-label="閉じる">
            <Icon name="close" size={18} />
          </button>
        </div>

        {!geminiConfigured && !needsConfig && (
          <div className="surface-subtle stack-xs" style={{ padding: 12 }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--warning)' }}>
              Gemini APIキーが未設定です
            </div>
            <p className="text-xs text-muted" style={{ margin: 0 }}>
              Google AI Studio で取得した Gemini API キーを設定画面から登録すると、レシート自動解析が使えます。
            </p>
            <div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToSettings();
                }}
                className="btn-secondary text-xs"
                style={{ padding: '6px 12px' }}
              >
                設定画面へ移動
              </button>
            </div>
          </div>
        )}

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={e => void handleFileSelected(e.target.files?.[0])}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={e => void handleFileSelected(e.target.files?.[0])}
        />

        <div className="two-col-grid" style={{ gap: 10 }}>
          <button
            type="button"
            disabled={scanning}
            onClick={() => cameraInputRef.current?.click()}
            className="btn-primary"
            style={{ width: '100%', padding: '12px 14px' }}
          >
            <Icon name="camera" size={18} /> カメラで撮影
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary"
            style={{ width: '100%', padding: '12px 14px' }}
          >
            <Icon name="upload" size={18} /> 画像を選択
          </button>
        </div>

        {previewUrl && (
          <div
            className="surface-subtle"
            style={{
              padding: 10,
              display: 'flex',
              justifyContent: 'center',
              maxHeight: 210,
              overflow: 'hidden'
            }}
          >
            <img
              src={previewUrl}
              alt="レシートプレビュー"
              style={{ maxHeight: 190, maxWidth: '100%', borderRadius: 8, objectFit: 'contain' }}
            />
          </div>
        )}

        {scanning && (
          <div className="surface-subtle row-wrap" style={{ padding: 14, justifyContent: 'center' }}>
            <span className="sync-spin" style={{ display: 'inline-flex', color: 'var(--primary)' }}>
              <Icon name="sync" size={18} />
            </span>
            <span className="text-sm font-semibold">Gemini でレシートを解析中...</span>
          </div>
        )}

        {errorMsg && (
          <div className="tint-error stack-xs" style={{ padding: '10px 12px', borderRadius: 12 }}>
            <div className="text-xs font-semibold">{errorMsg}</div>
            {needsConfig && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToSettings();
                  }}
                  className="btn-secondary text-xs"
                  style={{ padding: '6px 12px' }}
                >
                  設定画面でAPIキーを登録
                </button>
              </div>
            )}
          </div>
        )}

        {result && catMeta && (
          <div className="surface-subtle stack-sm" style={{ padding: 14 }}>
            <div className="row-between">
              <span className="badge-pill tint-success">読み取り完了</span>
              <span className="text-xs text-muted num">{formatDateJp(result.date)}</span>
            </div>

            <div className="row-between">
              <div>
                <div className="text-base font-bold">{result.storeName}</div>
                <div className="text-xs text-muted">
                  {catMeta.name} · {getPaymentMeta(result.paymentMethod as PaymentMethodId).name}
                </div>
              </div>
              <div className="text-2xl font-bold num">{formatYen(result.totalAmount)}</div>
            </div>

            {result.items.length > 0 && (
              <div
                style={{
                  borderTop: '1px solid var(--card-border)',
                  paddingTop: 8,
                  maxHeight: 120,
                  overflowY: 'auto'
                }}
                className="stack-xs"
              >
                {result.items.map((it, idx) => (
                  <div key={idx} className="row-between text-xs">
                    <span className="truncate text-muted">{it.name}</span>
                    <span className="num">{formatYen(it.price)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="two-col-grid" style={{ gap: 10, paddingTop: 4 }}>
              <button
                type="button"
                disabled={saving}
                onClick={() => onApplyToEntry(result)}
                className="btn-secondary text-xs"
              >
                内容を確認・修正
              </button>
              <button
                type="button"
                disabled={saving || result.totalAmount <= 0}
                onClick={() => void handleSaveNow()}
                className="btn-primary text-xs"
              >
                {saving ? '保存中...' : 'このまま保存する'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
