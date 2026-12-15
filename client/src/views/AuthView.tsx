import React, { useState } from 'react';
import { api } from '../api';
import type { UserInfo } from '../types';
import { Icon } from '../components/Icons';

interface AuthViewProps {
  initialized: boolean;
  notice?: string | null;
  onDismissNotice?: () => void;
  onAuthenticated: (user: UserInfo) => Promise<void>;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialized,
  notice,
  onDismissNotice,
  onAuthenticated
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>(initialized ? 'login' : 'signup');
  const [email, setEmail] = useState('');
  const [accountName, setAccountName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isSignup = mode === 'signup';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = isSignup
        ? await api.register({ email, accountName, password })
        : await api.login({ email, password });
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
            {!initialized && isSignup
              ? '初回セットアップ：アカウントを作成して始めます'
              : isSignup
                ? '新しいアカウントを作成します（家計簿データはアカウントごとに分離されます）'
                : 'スマホとPCで同期する自宅セルフホスト家計簿'}
          </p>
        </div>

        {notice && (
          <div
            className="tint-warning text-xs"
            role="status"
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8
            }}
          >
            <span>{notice}</span>
            {onDismissNotice && (
              <button
                type="button"
                onClick={onDismissNotice}
                className="btn-ghost"
                style={{ padding: 2, color: 'inherit', flexShrink: 0 }}
                aria-label="お知らせを閉じる"
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
        )}

        <div className="seg-control" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
            }}
            className={`seg-btn ${!isSignup ? 'is-active' : ''}`}
          >
            ログイン
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setErrorMsg(null);
            }}
            className={`seg-btn ${isSignup ? 'is-active' : ''}`}
          >
            新規アカウント作成
          </button>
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

          {isSignup && (
            <label className="stack-xs text-xs font-semibold text-muted">
              アカウント名
              <input
                type="text"
                required
                value={accountName}
                onChange={e => setAccountName(e.target.value)}
                placeholder="例: Yuki"
                className="input-field"
              />
            </label>
          )}

          <label className="stack-xs text-xs font-semibold text-muted">
            パスワード{isSignup ? '（8文字以上）' : ''}
            <input
              type="password"
              required
              minLength={isSignup ? 8 : 1}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              className="input-field"
            />
          </label>

          {errorMsg && (
            <div className="tint-error text-xs" style={{ padding: '8px 12px', borderRadius: 10 }}>
              {errorMsg}
            </div>
          )}

          <button type="submit" disabled={submitting} className="btn-primary" style={{ width: '100%', padding: '11px 16px' }}>
            {submitting
              ? '接続中...'
              : isSignup
                ? 'アカウントを作成して始める'
                : 'ログインして同期を開始'}
          </button>
        </form>

        <p className="text-xs text-muted" style={{ textAlign: 'center', margin: 0 }}>
          すべての家計簿データは自宅サーバーの SQLite に保存されます
        </p>
      </div>
    </div>
  );
};
