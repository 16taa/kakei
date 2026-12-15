import React from 'react';
import { Icon } from './Icons';

interface IdleWarningModalProps {
  open: boolean;
  remainingSec: number;
  warningTotalSec: number;
  extending: boolean;
  onExtend: () => Promise<void>;
  onLogoutNow: () => Promise<void>;
}

export const IdleWarningModal: React.FC<IdleWarningModalProps> = ({
  open,
  remainingSec,
  warningTotalSec,
  extending,
  onExtend,
  onLogoutNow
}) => {
  if (!open) return null;

  const pct =
    warningTotalSec > 0
      ? Math.max(0, Math.min(100, Math.round((remainingSec / warningTotalSec) * 100)))
      : 0;
  const isUrgent = remainingSec <= 15;
  const accentColor = isUrgent ? 'var(--error)' : 'var(--warning)';

  return (
    <div className="sheet-overlay" style={{ zIndex: 70 }}>
      <div
        className="sheet-panel"
        role="alertdialog"
        aria-modal="true"
        aria-label="自動ログアウトの警告"
        style={{ maxWidth: 420 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="icon-box tint-warning" style={{ width: 42, height: 42 }}>
            <Icon name="clock" size={20} />
          </span>
          <h2 className="text-lg font-bold" style={{ margin: 0 }}>
            まもなく自動ログアウトします
          </h2>
        </div>

        <p className="text-sm text-muted" style={{ margin: 0 }}>
          操作が行われない状態が続いています。セキュリティ保護のため、まもなく自動的にログアウトします。
        </p>

        <div className="surface-subtle stack-xs" style={{ padding: '14px 16px' }}>
          <div className="row-between">
            <span className="text-xs font-semibold text-muted">自動ログアウトまで</span>
            <span className="text-2xl font-bold num" style={{ color: accentColor }}>
              あと {remainingSec} 秒
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${pct}%`,
                backgroundColor: accentColor,
                transition: 'width 0.3s linear'
              }}
            />
          </div>
        </div>

        <div className="row-wrap" style={{ gap: 10 }}>
          <button
            type="button"
            disabled={extending}
            onClick={() => void onLogoutNow()}
            className="btn-secondary text-sm"
            style={{ flex: 1, padding: '11px 14px', color: 'var(--error)' }}
          >
            今すぐログアウト
          </button>
          <button
            type="button"
            autoFocus
            disabled={extending}
            onClick={() => void onExtend()}
            className="btn-primary text-sm"
            style={{ flex: 1, padding: '11px 14px' }}
          >
            {extending ? '延長中...' : 'ログインを続ける'}
          </button>
        </div>
      </div>
    </div>
  );
};
