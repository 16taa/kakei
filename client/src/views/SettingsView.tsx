import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { GeminiSettings, SessionInfo, ThemePreference, Transaction, UserInfo } from '../types';
import { formatMonthLabel, formatTimestampJst, formatYen, PAYMENT_METHODS, summarizeMonth } from '../utils';
import { Icon } from '../components/Icons';

interface SettingsViewProps {
  user: UserInfo;
  activeMonth: string;
  transactions: Transaction[];
  syncedAt: string;
  syncing: boolean;
  geminiSettings: GeminiSettings;
  themePref: ThemePreference;
  onChangeTheme: (pref: ThemePreference) => void;
  onSyncNow: () => Promise<void>;
  onUpdateGemini: (payload: { apiKey?: string | null; model?: string }) => Promise<void>;
  onOpenReceiptScan: () => void;
  onOpenRakutenImport: () => void;
  onLogout: () => Promise<void>;
  onToast: (msg: string) => void;
}

const PRESET_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  activeMonth,
  transactions,
  syncedAt,
  syncing,
  geminiSettings,
  themePref,
  onChangeTheme,
  onSyncNow,
  onUpdateGemini,
  onOpenReceiptScan,
  onOpenRakutenImport,
  onLogout,
  onToast
}) => {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState(geminiSettings.geminiModel || 'gemini-3.8-flash');
  const [savingGemini, setSavingGemini] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const res = await api.listSessions();
      setSessions(res.sessions);
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  useEffect(() => {
    setModelInput(geminiSettings.geminiModel || 'gemini-3.8-flash');
  }, [geminiSettings.geminiModel]);

  const handleSaveGemini = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGemini(true);
    try {
      await onUpdateGemini({
        apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : undefined,
        model: modelInput.trim() || 'gemini-3.8-flash'
      });
      setApiKeyInput('');
      onToast('Gemini API設定を保存しました');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setSavingGemini(false);
    }
  };

  const handleClearGeminiKey = async () => {
    setSavingGemini(true);
    try {
      await onUpdateGemini({ apiKey: null });
      onToast('保存済みのAPIキーを削除しました');
    } finally {
      setSavingGemini(false);
    }
  };

  const handleRevokeSession = async (id: string) => {
    try {
      const res = await api.revokeSession(id);
      if (res.revokedCurrent) {
        await onLogout();
        return;
      }
      setSessions(prev => prev.filter(s => s.id !== id));
      onToast('対象端末のセッションを切断しました');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '切断に失敗しました');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPass(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      onToast('パスワードを変更しました');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'パスワード変更に失敗しました');
    } finally {
      setChangingPass(false);
    }
  };

  const summary = summarizeMonth(transactions, activeMonth);

  return (
    <div className="two-col-grid">
      <div className="stack-lg">
        <section className="surface-card stack-md" style={{ padding: 20 }}>
          <div className="row-between">
            <div>
              <h1 className="text-lg font-bold" style={{ margin: 0 }}>
                アカウント・複数端末同期
              </h1>
              <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
                {user.displayName} ({user.email})
              </p>
            </div>
            <span className={`badge-pill ${syncing ? 'tint-warning' : 'tint-success'}`}>
              {syncing ? '同期中...' : '同期済み'}
            </span>
          </div>

          <div className="surface-subtle row-between" style={{ padding: '12px 14px' }}>
            <div>
              <div className="text-xs text-muted">最終同期（サーバーDB）</div>
              <div className="text-sm font-semibold num">{formatTimestampJst(syncedAt)}</div>
            </div>
            <button type="button" onClick={() => void onSyncNow()} disabled={syncing} className="btn-primary text-xs">
              <span className={syncing ? 'sync-spin' : ''} style={{ display: 'inline-flex' }}>
                <Icon name="sync" size={14} />
              </span>
              今すぐ同期
            </button>
          </div>

          <div className="stack-xs">
            <div className="row-between">
              <span className="text-xs font-semibold text-muted">ログイン中の端末 ({sessions.length})</span>
              <button type="button" onClick={() => void loadSessions()} className="btn-ghost text-xs">
                更新
              </button>
            </div>

            {loadingSessions ? (
              <div className="text-xs text-muted">読み込み中...</div>
            ) : (
              sessions.map(s => (
                <div key={s.id} className="surface-subtle row-between" style={{ padding: '10px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <Icon name={/iPhone|iPad|Android/.test(s.deviceLabel) ? 'phone' : 'monitor'} size={16} />
                    <div style={{ minWidth: 0 }}>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        <span className="text-sm font-semibold">{s.deviceLabel}</span>
                        {s.isCurrent && <span className="badge-pill tint-primary">この端末</span>}
                      </div>
                      <div className="text-xs text-muted num">最終アクセス: {formatTimestampJst(s.lastSeenAt)}</div>
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(s.id)}
                      className="btn-ghost text-xs"
                      style={{ color: 'var(--error)' }}
                    >
                      切断
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="surface-card stack-md" style={{ padding: 20 }}>
          <div className="row-between">
            <div>
              <h2 className="text-base font-bold" style={{ margin: 0 }}>
                レシート読込（Gemini API）
              </h2>
              <p className="text-xs text-muted" style={{ margin: '2px 0 0' }}>
                Google AI Studio で取得した Gemini API キーを設定
              </p>
            </div>
            <span className={`badge-pill ${geminiSettings.geminiConfigured ? 'tint-success' : 'tint-warning'}`}>
              {geminiSettings.geminiSource === 'db'
                ? '設定済み (アプリ設定)'
                : geminiSettings.geminiSource === 'env'
                  ? '設定済み (.env)'
                  : '未設定'}
            </span>
          </div>

          <form onSubmit={e => void handleSaveGemini(e)} className="stack-sm">
            <label className="stack-xs text-xs font-semibold text-muted">
              Gemini APIキー
              <input
                type="password"
                value={apiKeyInput}
                onChange={e => setApiKeyInput(e.target.value)}
                placeholder={geminiSettings.geminiConfigured ? '変更する場合のみ新しいキーを入力' : 'AIza...'}
                className="input-field"
                autoComplete="off"
              />
            </label>

            <label className="stack-xs text-xs font-semibold text-muted">
              使用モデル
              <select
                value={PRESET_MODELS.includes(modelInput) ? modelInput : '__custom__'}
                onChange={e => {
                  if (e.target.value !== '__custom__') setModelInput(e.target.value);
                }}
                className="input-field"
              >
                <option value="gemini-3.8-flash">gemini-3.8-flash（推奨・高精度）</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite（高速・低コスト）</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                {!PRESET_MODELS.includes(modelInput) && <option value="__custom__">{modelInput}</option>}
              </select>
            </label>

            <div className="row-wrap">
              <button type="submit" disabled={savingGemini} className="btn-primary text-xs">
                {savingGemini ? '保存中...' : 'API設定を保存'}
              </button>
              {geminiSettings.geminiSource === 'db' && (
                <button
                  type="button"
                  disabled={savingGemini}
                  onClick={() => void handleClearGeminiKey()}
                  className="btn-secondary text-xs"
                >
                  保存キーを削除
                </button>
              )}
            </div>
          </form>

          <p className="text-xs text-muted" style={{ margin: 0 }}>
            ※Google AI Studio の Paid API Key を利用すると、送信した画像データは Google のモデル学習に使用されません。
          </p>
        </section>
      </div>

      <div className="stack-lg">
        <section className="surface-card stack-sm" style={{ padding: 20 }}>
          <h2 className="text-base font-bold" style={{ margin: 0 }}>
            取り込み・データ管理
          </h2>
          <div className="two-col-grid" style={{ gap: 10 }}>
            <button type="button" onClick={onOpenReceiptScan} className="btn-secondary text-xs">
              <Icon name="camera" size={15} /> レシート読込
            </button>
            <button type="button" onClick={onOpenRakutenImport} className="btn-secondary text-xs">
              <Icon name="card" size={15} /> 楽天カードCSV取込
            </button>
            <a href="/api/export/csv" download className="btn-secondary text-xs" style={{ textDecoration: 'none' }}>
              <Icon name="download" size={15} /> CSVエクスポート
            </a>
            <a href="/api/export/json" download className="btn-secondary text-xs" style={{ textDecoration: 'none' }}>
              <Icon name="download" size={15} /> JSONバックアップ
            </a>
          </div>
        </section>

        <section className="surface-card stack-sm" style={{ padding: 20 }}>
          <h2 className="text-base font-bold" style={{ margin: 0 }}>
            {formatMonthLabel(activeMonth)} 支払い方法別の支出
          </h2>
          <div>
            {PAYMENT_METHODS.map((p, idx) => {
              const val = summary.byPay[p.id] || 0;
              const pct = summary.expense > 0 ? Math.round((val / summary.expense) * 100) : 0;
              return (
                <div
                  key={p.id}
                  className="row-between text-sm"
                  style={{
                    padding: '9px 0',
                    borderBottom: idx === PAYMENT_METHODS.length - 1 ? 'none' : '1px solid var(--card-border)'
                  }}
                >
                  <span>{p.name}</span>
                  <span className="num" style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                    <span className="text-xs text-muted">{pct}%</span>
                    <span className="font-semibold">{formatYen(val)}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="surface-card stack-md" style={{ padding: 20 }}>
          <div className="row-between" style={{ flexWrap: 'wrap' }}>
            <h2 className="text-base font-bold" style={{ margin: 0 }}>
              外観テーマ
            </h2>
            <div className="seg-control">
              {(
                [
                  { id: 'system', label: '自動' },
                  { id: 'light', label: 'ライト' },
                  { id: 'dark', label: 'ダーク' }
                ] as const
              ).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTheme(t.id)}
                  className={`seg-btn ${themePref === t.id ? 'is-active' : ''}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={e => void handleChangePassword(e)}
            className="stack-xs"
            style={{ paddingTop: 12, borderTop: '1px solid var(--card-border)' }}
          >
            <div className="text-xs font-semibold text-muted">パスワード変更</div>
            <div className="row-wrap">
              <input
                type="password"
                required
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder="現在のパスワード"
                className="input-field"
                style={{ flex: 1, minWidth: 140 }}
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="新しいパスワード (8文字+)"
                className="input-field"
                style={{ flex: 1, minWidth: 160 }}
              />
              <button type="submit" disabled={changingPass} className="btn-secondary text-xs">
                変更
              </button>
            </div>
          </form>

          <button
            type="button"
            onClick={() => void onLogout()}
            className="btn-ghost"
            style={{ width: '100%', color: 'var(--error)', justifyContent: 'center' }}
          >
            <Icon name="logout" size={16} /> この端末からログアウト
          </button>
        </section>
      </div>
    </div>
  );
};
