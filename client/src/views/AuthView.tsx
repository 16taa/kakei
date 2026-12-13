import React, { useState } from 'react';
import { api } from '../api';
import type { UserInfo } from '../types';
import { Icon } from '../components/Icons';

interface AuthViewProps {
  initialized: boolean;
  onAuthenticated: (user: UserInfo) => Promise<void>;
}

export const AuthView: React.FC<AuthViewProps> = ({ initialized, onAuthenticated }) => {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('My Kakei');
  const [password, setPassword] = useState('');
  const [includeSampleData, setIncludeSampleData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = initialized
        ? await api.login({ email, password })
        : await api.setup({ email, displayName, password, includeSampleData });
      await onAuthenticated(res.user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '処理に失敗しました。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="surface-card stack-md" style={{ width: '100%', maxWidth: 420, padding: '28px 24px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <div className="icon-box tint-primary" style={{ width: 48, height: 48, borderRadius: 16 }}>
            <Icon name="logo" size={24} />
          </div>
          <h1 className="text-2xl font-bold" style={{ margin: 0 }}>
            Kakei
          </h1>
          <p className="text-xs text-muted" style={{ margin: 0 }}>
            {initialized
              ? 'スマホとPCで同期する自宅セルフホスト家計簿'
              : '初回セットアップ：このサーバーのオーナーアカウントを作成します'}
          </p>
        </div>

        <form onSubmit={e => void handleSubmit(e)} className="stack-sm">
          <label className="stack-xs text-xs font-semibold text-muted">
            メールアドレス
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="input-field"
            />
          </label>

          {!initialized && (
            <label className="stack-xs text-xs font-semibold text-muted">
              表示名
              <input
                type="text"
                required
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                placeholder="例: Yuki"
                className="input-field"
              />
            </label>
          )}

          <label className="stack-xs text-xs font-semibold text-muted">
            パスワード{!initialized ? '（8文字以上）' : ''}
            <input
              type="password"
              required
              minLength={initialized ? 1 : 8}
              autoComplete={initialized ? 'current-password' : 'new-password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              className="input-field"
            />
          </label>

          {!initialized && (
            <label
              className="surface-subtle"
              style={{
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                cursor: 'pointer'
              }}
            >
              <input
                type="checkbox"
                checked={includeSampleData}
                onChange={e => setIncludeSampleData(e.target.checked)}
                style={{ width: 16, height: 16, accentColor: 'var(--primary)' }}
              />
              <span className="text-xs">サンプルデータ（過去6ヶ月分）を入れて始める</span>
            </label>
          )}

          {errorMsg && (
            <div className="tint-error text-xs" style={{ padding: '8px 12px', borderRadius: 10 }}>
              {errorMsg}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary" style={{ width: '100%', padding: '11px 16px' }}>
            {submitting
              ? '接続中...'
              : initialized
                ? 'ログインして同期を開始'
                : 'アカウントを作成して始める'}
          </button>
        </form>

        <p className="text-xs text-muted" style={{ textAlign: 'center', margin: 0 }}>
          すべての家計簿データは自宅サーバーの SQLite に保存されます
        </p>
      </div>
    </div>
  );
};
