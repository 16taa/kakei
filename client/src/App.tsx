import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, setUnauthorizedHandler } from './api';
import { buildDraftFromTx, EntrySheet, type EntryDraft } from './components/EntrySheet';
import { CsvImportModal } from './components/CsvImportModal';
import { Icon } from './components/Icons';
import { IdleWarningModal } from './components/IdleWarningModal';
import { MonthYearPicker } from './components/MonthYearPicker';
import { ReceiptScanModal } from './components/ReceiptScanModal';
import { Toast } from './components/Toast';
import type {
  AppTab,
  Category,
  GeminiSettings,
  PaymentMethodId,
  ReceiptScanResult,
  RecurringTemplate,
  SessionConfig,
  ThemePreference,
  Transaction,
  TxType,
  UserInfo
} from './types';
import { formatShortMonth, getTodayJst } from './utils';
import { AnalyticsView } from './views/AnalyticsView';
import { AuthView } from './views/AuthView';
import { HistoryView } from './views/HistoryView';
import { HomeView } from './views/HomeView';
import { SettingsView } from './views/SettingsView';

function applyDocumentTheme(pref: ThemePreference) {
  const dark =
    pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

function makeEmptyDraft(categories: Category[], type: TxType = 'expense', presetDate?: string): EntryDraft {
  const firstCat = categories.find(c => c.type === type)?.id || (type === 'expense' ? 'food' : 'salary');
  return {
    editId: null,
    type,
    amountStr: '0',
    categoryId: firstCat,
    date: presetDate || getTodayJst(),
    paymentMethod: type === 'expense' ? 'card' : 'bank',
    memo: '',
    source: 'manual'
  };
}

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [sessionConfig, setSessionConfig] = useState<SessionConfig>({
    idleTimeoutMs: 30 * 60 * 1000,
    idleWarningMs: 60 * 1000
  });
  const [logoutNotice, setLogoutNotice] = useState<string | null>(null);
  const [idleWarningOpen, setIdleWarningOpen] = useState(false);
  const [idleRemainingSec, setIdleRemainingSec] = useState(60);
  const [extendingSession, setExtendingSession] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [recurringTemplates, setRecurringTemplates] = useState<RecurringTemplate[]>([]);
  const [geminiSettings, setGeminiSettings] = useState<GeminiSettings>({
    geminiConfigured: false,
    geminiSource: 'none',
    geminiModel: 'gemini-3.8-flash'
  });
  const [syncedAt, setSyncedAt] = useState<string>(new Date().toISOString());
  const [syncing, setSyncing] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [activeMonth, setActiveMonth] = useState<string>(() => getTodayJst().slice(0, 7));
  const [historyCatFilter, setHistoryCatFilter] = useState<string>('all');

  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('kakei_theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore
    }
    return 'system';
  });

  const [entryOpen, setEntryOpen] = useState(false);
  const [entryDraft, setEntryDraft] = useState<EntryDraft>(() => makeEmptyDraft([]));
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState<'sidebar' | 'mobile' | null>(null);

  const [toast, setToast] = useState<{ message: string; undoTx?: Transaction | null } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastAutoSyncRef = useRef<number>(0);
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastStorageWriteAtRef = useRef<number>(0);
  const lastServerKeepaliveAtRef = useRef<number>(Date.now());
  const idleWarningOpenRef = useRef<boolean>(false);
  const autoLoggingOutRef = useRef<boolean>(false);
  const sidebarProfileRef = useRef<HTMLDivElement | null>(null);
  const mobileProfileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inSidebar = sidebarProfileRef.current?.contains(target);
      const inMobile = mobileProfileRef.current?.contains(target);
      if (!inSidebar && !inMobile) {
        setProfileMenuOpen(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProfileMenuOpen(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

  const showToast = useCallback((message: string, undoTx: Transaction | null = null) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ message, undoTx });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, undoTx ? 5000 : 2800);
  }, []);

  useEffect(() => {
    applyDocumentTheme(themePref);
    try {
      localStorage.setItem('kakei_theme', themePref);
    } catch {
      // ignore
    }
    if (themePref !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyDocumentTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themePref]);

  const setIdleWarningState = useCallback((open: boolean) => {
    idleWarningOpenRef.current = open;
    setIdleWarningOpen(open);
  }, []);

  const resetClientSessionState = useCallback(
    (notice: string | null) => {
      setIdleWarningState(false);
      setExtendingSession(false);
      setProfileMenuOpen(null);
      setEntryOpen(false);
      setReceiptModalOpen(false);
      setCsvModalOpen(false);
      setUser(null);
      setTransactions([]);
      setCategories([]);
      setRecurringTemplates([]);
      setActiveTab('home');
      setLogoutNotice(notice);
    },
    [setIdleWarningState]
  );

  const loadBootstrap = useCallback(async (quiet = false) => {
    if (!quiet) setSyncing(true);
    try {
      const data = await api.bootstrap();
      setUser(data.user);
      setCategories(data.categories);
      setTransactions(data.transactions);
      setRecurringTemplates(data.recurringTemplates);
      setGeminiSettings(data.settings);
      setSyncedAt(data.syncedAt);
      if (data.sessionConfig) {
        setSessionConfig(data.sessionConfig);
      }
      lastAutoSyncRef.current = Date.now();
    } catch (err) {
      if (!quiet) {
        showToast(err instanceof Error ? err.message : '同期に失敗しました');
      }
    } finally {
      if (!quiet) setSyncing(false);
    }
  }, [showToast]);

  const handleLogout = useCallback(async () => {
    resetClientSessionState(null);
    try {
      localStorage.setItem('kakei_logout_event', String(Date.now()));
    } catch {
      // ignore
    }
    await api.logout().catch(() => undefined);
  }, [resetClientSessionState]);

  const handleAutoLogout = useCallback(
    async (reason?: string) => {
      if (autoLoggingOutRef.current) return;
      autoLoggingOutRef.current = true;
      const msg =
        reason ||
        (sessionConfig.idleTimeoutMs === 30 * 60 * 1000
          ? '30分間操作がなかったため自動ログアウトしました。再度ログインしてください。'
          : '一定時間操作がなかったため自動ログアウトしました。再度ログインしてください。');
      resetClientSessionState(msg);
      try {
        localStorage.setItem('kakei_logout_event', String(Date.now()));
      } catch {
        // ignore
      }
      await api.logout().catch(() => undefined);
      showToast('自動ログアウトしました');
    },
    [resetClientSessionState, sessionConfig.idleTimeoutMs, showToast]
  );

  const handleExtendSession = useCallback(async () => {
    setExtendingSession(true);
    try {
      const res = await api.keepalive();
      if (res.sessionConfig) {
        setSessionConfig(res.sessionConfig);
      }
      const now = Date.now();
      lastActivityAtRef.current = now;
      lastServerKeepaliveAtRef.current = now;
      setIdleWarningState(false);
      try {
        localStorage.setItem('kakei_last_activity', String(now));
      } catch {
        // ignore
      }
      showToast('ログインを延長しました');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await handleAutoLogout('セッションの有効期限が切れたため自動ログアウトしました。再度ログインしてください。');
      } else {
        showToast(err instanceof Error ? err.message : 'セッションの延長に失敗しました');
      }
    } finally {
      setExtendingSession(false);
    }
  }, [handleAutoLogout, setIdleWarningState, showToast]);

  useEffect(() => {
    void (async () => {
      try {
        const status = await api.authStatus();
        setInitialized(status.initialized);
        if (status.sessionConfig) {
          setSessionConfig(status.sessionConfig);
        }
        if (status.authenticated && status.user) {
          const now = Date.now();
          lastActivityAtRef.current = now;
          lastServerKeepaliveAtRef.current = now;
          await loadBootstrap(true);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!user) {
      setUnauthorizedHandler(null);
      return;
    }
    setUnauthorizedHandler(() => {
      void handleAutoLogout(
        'セッションの有効期限が切れたか、一定時間操作がなかったため自動ログアウトしました。再度ログインしてください。'
      );
    });
    return () => setUnauthorizedHandler(null);
  }, [user, handleAutoLogout]);

  // Automatic multi-device background refresh when returning to tab/app
  useEffect(() => {
    if (!user) return;
    const syncIfStale = () => {
      if (document.visibilityState === 'hidden') return;
      const idleElapsed = Date.now() - lastActivityAtRef.current;
      if (idleElapsed >= Math.max(0, sessionConfig.idleTimeoutMs - sessionConfig.idleWarningMs)) {
        return;
      }
      if (Date.now() - lastAutoSyncRef.current < 5000) return;
      void loadBootstrap(true);
    };
    window.addEventListener('focus', syncIfStale);
    document.addEventListener('visibilitychange', syncIfStale);
    return () => {
      window.removeEventListener('focus', syncIfStale);
      document.removeEventListener('visibilitychange', syncIfStale);
    };
  }, [user, sessionConfig, loadBootstrap]);

  // Inactivity timeout monitor (30-min default idle -> 1-min countdown warning -> auto logout)
  useEffect(() => {
    if (!user) return;
    const { idleTimeoutMs, idleWarningMs } = sessionConfig;
    const warningThresholdMs = Math.max(0, idleTimeoutMs - idleWarningMs);
    const keepaliveThrottleMs = Math.min(5 * 60 * 1000, Math.max(1500, Math.floor(idleTimeoutMs / 3)));

    const onActivity = () => {
      if (idleWarningOpenRef.current) return;
      const now = Date.now();
      if (now - lastActivityAtRef.current < 1000) return;
      lastActivityAtRef.current = now;
      if (now - lastStorageWriteAtRef.current >= 2000) {
        lastStorageWriteAtRef.current = now;
        try {
          localStorage.setItem('kakei_last_activity', String(now));
        } catch {
          // ignore
        }
      }
    };

    const evaluateIdle = () => {
      if (autoLoggingOutRef.current) return;
      const now = Date.now();
      const elapsed = now - lastActivityAtRef.current;
      const remainingMs = idleTimeoutMs - elapsed;

      if (remainingMs <= 0) {
        setIdleWarningState(false);
        void handleAutoLogout();
        return;
      }

      if (elapsed >= warningThresholdMs) {
        const sec = Math.max(1, Math.ceil(remainingMs / 1000));
        if (!idleWarningOpenRef.current) {
          setIdleWarningState(true);
        }
        setIdleRemainingSec(sec);
        return;
      }

      if (idleWarningOpenRef.current) {
        setIdleWarningState(false);
      }

      if (
        lastActivityAtRef.current > lastServerKeepaliveAtRef.current &&
        now - lastServerKeepaliveAtRef.current >= keepaliveThrottleMs
      ) {
        lastServerKeepaliveAtRef.current = now;
        void api.keepalive().catch(() => undefined);
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState !== 'hidden') {
        evaluateIdle();
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'kakei_last_activity' && e.newValue) {
        const ts = Number(e.newValue);
        if (Number.isFinite(ts) && ts > lastActivityAtRef.current) {
          lastActivityAtRef.current = ts;
          if (idleWarningOpenRef.current && Date.now() - ts < warningThresholdMs) {
            setIdleWarningState(false);
          }
        }
      } else if (e.key === 'kakei_logout_event' && e.newValue) {
        resetClientSessionState(null);
      }
    };

    const events = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'] as const;
    for (const ev of events) {
      window.addEventListener(ev, onActivity, { passive: true, capture: true });
    }
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('storage', onStorage);

    const timerId = window.setInterval(evaluateIdle, 500);
    evaluateIdle();

    return () => {
      window.clearInterval(timerId);
      for (const ev of events) {
        window.removeEventListener(ev, onActivity, { capture: true });
      }
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('storage', onStorage);
    };
  }, [user, sessionConfig, handleAutoLogout, resetClientSessionState, setIdleWarningState]);

  const handleAuthenticated = async () => {
    setInitialized(true);
    setLogoutNotice(null);
    autoLoggingOutRef.current = false;
    const now = Date.now();
    lastActivityAtRef.current = now;
    lastServerKeepaliveAtRef.current = now;
    setIdleWarningState(false);
    try {
      localStorage.setItem('kakei_last_activity', String(now));
    } catch {
      // ignore
    }
    await loadBootstrap(false);
    showToast('同期が完了しました');
  };

  const handleOpenNew = (type: TxType = 'expense', presetDate?: string) => {
    const defaultDate =
      presetDate || (activeMonth === getTodayJst().slice(0, 7) ? getTodayJst() : `${activeMonth}-15`);
    setEntryDraft(makeEmptyDraft(categories, type, defaultDate));
    setEntryOpen(true);
  };

  const handleEditTx = (tx: Transaction) => {
    setEntryDraft(buildDraftFromTx(tx));
    setEntryOpen(true);
  };

  const handleSaveEntry = async (payload: {
    editId: string | null;
    type: TxType;
    amount: number;
    categoryId: string;
    date: string;
    paymentMethod: PaymentMethodId;
    memo: string;
    source: 'manual' | 'receipt' | 'csv_import' | 'rakuten_csv' | 'recurring';
  }) => {
    if (payload.editId) {
      const res = await api.updateTransaction(payload.editId, payload);
      setTransactions(prev => prev.map(t => (t.id === res.transaction.id ? res.transaction : t)));
      showToast('取引を更新しました');
    } else {
      const res = await api.createTransaction(payload);
      setTransactions(prev => [res.transaction, ...prev]);
      showToast('収支を記録しました');
    }
    setActiveMonth(payload.date.slice(0, 7));
    setSyncedAt(new Date().toISOString());
    setEntryOpen(false);
  };

  const handleDeleteEntry = async (id: string) => {
    const target = transactions.find(t => t.id === id) || null;
    await api.deleteTransaction(id);
    setTransactions(prev => prev.filter(t => t.id !== id));
    setSyncedAt(new Date().toISOString());
    setEntryOpen(false);
    showToast('取引を削除しました', target);
  };

  const handleUndoDelete = async () => {
    if (!toast?.undoTx) return;
    const item = toast.undoTx;
    setToast(null);
    const res = await api.createTransaction({
      date: item.date,
      type: item.type,
      categoryId: item.categoryId,
      amount: item.amount,
      paymentMethod: item.paymentMethod,
      memo: item.memo,
      source: (item.source as 'manual' | 'receipt' | 'csv_import' | 'rakuten_csv' | 'recurring') || 'manual'
    });
    setTransactions(prev => [res.transaction, ...prev]);
    setSyncedAt(new Date().toISOString());
    showToast('取引を元に戻しました');
  };

  const handleApplyReceiptToEntry = (result: ReceiptScanResult) => {
    setReceiptModalOpen(false);
    setEntryDraft({
      editId: null,
      type: 'expense',
      amountStr: String(result.totalAmount || 0),
      categoryId: result.categoryId,
      date: result.date,
      paymentMethod: result.paymentMethod,
      memo: result.storeName,
      source: 'receipt'
    });
    setEntryOpen(true);
  };

  const handleSaveReceiptDirect = async (result: ReceiptScanResult) => {
    const res = await api.createTransaction({
      date: result.date,
      type: 'expense',
      categoryId: result.categoryId,
      amount: result.totalAmount,
      paymentMethod: result.paymentMethod,
      memo: result.storeName,
      source: 'receipt'
    });
    setTransactions(prev => [res.transaction, ...prev]);
    setActiveMonth(result.date.slice(0, 7));
    setSyncedAt(new Date().toISOString());
    setReceiptModalOpen(false);
    showToast('レシートを保存しました');
  };

  const handleBookRecurring = async (tpl: RecurringTemplate) => {
    const res = await api.bookRecurring(tpl.id, activeMonth);
    setTransactions(prev => [res.transaction, ...prev]);
    setSyncedAt(new Date().toISOString());
    showToast(`${tpl.memo}を${formatShortMonth(activeMonth)}分に計上しました`);
  };

  if (loading) {
    return (
      <div className="auth-shell">
        <div className="text-sm text-muted">読み込み中...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthView
          initialized={initialized}
          notice={logoutNotice}
          onDismissNotice={() => setLogoutNotice(null)}
          onAuthenticated={handleAuthenticated}
        />
        {toast && <Toast message={toast.message} />}
      </>
    );
  }

  const initials = (user.displayName || user.email || 'K').slice(0, 1).toUpperCase();
  const navItems: Array<{ id: AppTab; label: string; short: string; icon: string }> = [
    { id: 'home', label: 'ホーム', short: 'ホーム', icon: 'home' },
    { id: 'history', label: '履歴・カレンダー', short: '履歴', icon: 'history' },
    { id: 'analytics', label: '分析・予算', short: '分析', icon: 'analytics' },
    { id: 'settings', label: '設定・同期', short: '設定', icon: 'settings' }
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="メインナビゲーション">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 8px', marginBottom: 20 }}>
          <div className="icon-box tint-primary" style={{ width: 36, height: 36, borderRadius: 11 }}>
            <Icon name="logo" size={19} />
          </div>
          <div>
            <div className="text-base font-bold" style={{ lineHeight: 1.2 }}>
              Kakei
            </div>
            <div className="text-xs text-muted">スマート家計簿</div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleOpenNew('expense')}
          className="btn-primary text-sm"
          style={{ width: '100%', marginBottom: 18 }}
        >
          <Icon name="plus" size={16} /> 収支を記録
        </button>

        <nav className="stack-xs" style={{ flex: 1 }}>
          {navItems.map(n => (
            <button
              key={n.id}
              type="button"
              onClick={() => setActiveTab(n.id)}
              className={`sidebar-nav-btn ${activeTab === n.id ? 'is-active' : ''}`}
            >
              <Icon name={n.icon} size={18} />
              <span>{n.label}</span>
            </button>
          ))}
        </nav>

        <div
          style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }}
          className="profile-menu-wrap"
          ref={sidebarProfileRef}
        >
          {profileMenuOpen === 'sidebar' && (
            <div className="surface-card profile-popover is-up" role="menu" aria-label="アカウントメニュー">
              <div style={{ padding: '4px 6px 8px', borderBottom: '1px solid var(--card-border)' }}>
                <div className="text-xs font-bold truncate">{user.displayName}</div>
                <div className="text-xs text-muted truncate">{user.email}</div>
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(null);
                  setActiveTab('settings');
                }}
                className="btn-ghost text-xs"
                style={{ justifyContent: 'flex-start', padding: '7px 8px' }}
              >
                <Icon name="settings" size={14} /> 設定・同期
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleLogout()}
                className="btn-ghost text-xs"
                style={{ justifyContent: 'flex-start', padding: '7px 8px', color: 'var(--error)' }}
              >
                <Icon name="logout" size={14} /> ログアウト
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setProfileMenuOpen(prev => (prev === 'sidebar' ? null : 'sidebar'))}
            className="sidebar-profile-btn"
            aria-expanded={profileMenuOpen === 'sidebar'}
            aria-haspopup="menu"
            aria-label="アカウントメニューを開く"
          >
            <div
              className="tint-primary text-xs font-bold"
              style={{
                width: 32,
                height: 32,
                borderRadius: 999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              {initials}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="text-xs font-semibold truncate">{user.displayName}</div>
              <div className="text-xs" style={{ color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: 'var(--success)' }} />
                {syncing ? '同期中...' : '同期済み'}
              </div>
            </div>
          </button>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <MonthYearPicker activeMonth={activeMonth} onChangeMonth={setActiveMonth} align="left" />

          <div className="row-wrap">
            <button type="button" onClick={() => setReceiptModalOpen(true)} className="btn-secondary text-xs">
              <Icon name="camera" size={14} /> レシート撮影
            </button>
            <button type="button" onClick={() => setCsvModalOpen(true)} className="btn-secondary text-xs">
              <Icon name="card" size={14} /> CSV取込
            </button>
            <button type="button" onClick={() => void loadBootstrap(false)} className="btn-secondary text-xs">
              <span className={syncing ? 'sync-spin' : ''} style={{ display: 'inline-flex' }}>
                <Icon name="sync" size={14} />
              </span>
              {syncing ? '同期中...' : '同期済み'}
            </button>
          </div>
        </header>

        <header className="mobile-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="icon-box tint-primary" style={{ width: 32, height: 32, borderRadius: 10 }}>
              <Icon name="logo" size={17} />
            </div>
            <span className="text-sm font-bold">Kakei</span>
          </div>

          <MonthYearPicker activeMonth={activeMonth} onChangeMonth={setActiveMonth} align="center" compact />

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              onClick={() => setReceiptModalOpen(true)}
              className="btn-ghost"
              style={{ padding: 6 }}
              aria-label="レシート撮影"
            >
              <Icon name="camera" size={18} />
            </button>
            <button
              type="button"
              onClick={() => void loadBootstrap(false)}
              className="btn-ghost"
              style={{ padding: 6, color: 'var(--success)' }}
              aria-label="同期"
            >
              <span className={syncing ? 'sync-spin' : ''} style={{ display: 'inline-flex' }}>
                <Icon name="sync" size={17} />
              </span>
            </button>
            <div className="profile-menu-wrap" ref={mobileProfileRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen(prev => (prev === 'mobile' ? null : 'mobile'))}
                className="btn-ghost"
                style={{ padding: 2 }}
                aria-expanded={profileMenuOpen === 'mobile'}
                aria-haspopup="menu"
                aria-label="アカウントメニューを開く"
              >
                <span
                  className="tint-primary text-xs font-bold"
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 999,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {initials}
                </span>
              </button>
              {profileMenuOpen === 'mobile' && (
                <div className="surface-card profile-popover is-down-right" role="menu" aria-label="モバイルアカウントメニュー">
                  <div style={{ padding: '4px 6px 8px', borderBottom: '1px solid var(--card-border)' }}>
                    <div className="text-xs font-bold truncate">{user.displayName}</div>
                    <div className="text-xs text-muted truncate">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(null);
                      setActiveTab('settings');
                    }}
                    className="btn-ghost text-xs"
                    style={{ justifyContent: 'flex-start', padding: '7px 8px' }}
                  >
                    <Icon name="settings" size={14} /> 設定・同期
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleLogout()}
                    className="btn-ghost text-xs"
                    style={{ justifyContent: 'flex-start', padding: '7px 8px', color: 'var(--error)' }}
                  >
                    <Icon name="logout" size={14} /> ログアウト
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="main-scroll">
          <div className="content-container">
            {activeTab === 'home' && (
              <HomeView
                activeMonth={activeMonth}
                categories={categories}
                transactions={transactions}
                recurringTemplates={recurringTemplates}
                onOpenNew={t => handleOpenNew(t)}
                onEditTx={handleEditTx}
                onOpenReceiptScan={() => setReceiptModalOpen(true)}
                onOpenCsvImport={() => setCsvModalOpen(true)}
                onBookRecurring={handleBookRecurring}
                onFilterCategory={catId => {
                  setHistoryCatFilter(catId);
                  setActiveTab('history');
                }}
                onGoHistory={() => setActiveTab('history')}
                onGoAnalytics={() => setActiveTab('analytics')}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView
                activeMonth={activeMonth}
                categories={categories}
                transactions={transactions}
                initialCategoryFilter={historyCatFilter}
                onChangeMonth={setActiveMonth}
                onClearInitialFilter={() => setHistoryCatFilter('all')}
                onEditTx={handleEditTx}
                onOpenNewForDate={d => handleOpenNew('expense', d)}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView
                activeMonth={activeMonth}
                categories={categories}
                transactions={transactions}
                recurringTemplates={recurringTemplates}
                onUpdateBudget={async (catId, budget) => {
                  await api.updateBudget(catId, budget);
                  setCategories(prev =>
                    prev.map(c => (c.id === catId ? { ...c, monthlyBudget: budget } : c))
                  );
                  showToast('予算を更新しました');
                }}
                onCreateCategory={async payload => {
                  const res = await api.createCategory(payload);
                  setCategories(prev => [...prev, res.category]);
                  showToast('カテゴリを追加しました');
                }}
                onCreateRecurring={async payload => {
                  const res = await api.createRecurring(payload);
                  setRecurringTemplates(prev => [...prev, res.recurringTemplate]);
                  showToast('固定費テンプレートを追加しました');
                }}
                onUpdateRecurring={async (id, payload) => {
                  const res = await api.updateRecurring(id, payload);
                  setRecurringTemplates(prev => prev.map(r => (r.id === id ? res.recurringTemplate : r)));
                  showToast('固定費テンプレートを更新しました');
                }}
                onDeleteRecurring={async id => {
                  await api.deleteRecurring(id);
                  setRecurringTemplates(prev => prev.filter(r => r.id !== id));
                  showToast('テンプレートを削除しました');
                }}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                user={user}
                activeMonth={activeMonth}
                transactions={transactions}
                syncedAt={syncedAt}
                syncing={syncing}
                geminiSettings={geminiSettings}
                themePref={themePref}
                onChangeTheme={setThemePref}
                onSyncNow={() => loadBootstrap(false)}
                onUpdateGemini={async payload => {
                  const res = await api.updateGeminiSettings(payload);
                  setGeminiSettings(res.settings);
                }}
                onOpenReceiptScan={() => setReceiptModalOpen(true)}
                onOpenCsvImport={() => setCsvModalOpen(true)}
                onLogout={handleLogout}
                onToast={msg => showToast(msg)}
              />
            )}
          </div>
        </main>
      </div>

      <nav className="bottom-nav" aria-label="モバイルナビゲーション">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className={`bottom-nav-btn ${activeTab === 'home' ? 'is-active' : ''}`}
        >
          <Icon name="home" size={19} />
          <span>ホーム</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`bottom-nav-btn ${activeTab === 'history' ? 'is-active' : ''}`}
        >
          <Icon name="history" size={19} />
          <span>履歴</span>
        </button>
        <button type="button" onClick={() => handleOpenNew('expense')} className="fab-btn" aria-label="収支を記録">
          <Icon name="plus" size={22} />
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`bottom-nav-btn ${activeTab === 'analytics' ? 'is-active' : ''}`}
        >
          <Icon name="analytics" size={19} />
          <span>分析</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`bottom-nav-btn ${activeTab === 'settings' ? 'is-active' : ''}`}
        >
          <Icon name="settings" size={19} />
          <span>設定</span>
        </button>
      </nav>

      <EntrySheet
        open={entryOpen}
        initialDraft={entryDraft}
        categories={categories}
        onClose={() => setEntryOpen(false)}
        onOpenReceiptScan={() => {
          setEntryOpen(false);
          setReceiptModalOpen(true);
        }}
        onSave={handleSaveEntry}
        onDelete={handleDeleteEntry}
      />

      <ReceiptScanModal
        open={receiptModalOpen}
        categories={categories}
        geminiConfigured={geminiSettings.geminiConfigured}
        onClose={() => setReceiptModalOpen(false)}
        onGoToSettings={() => setActiveTab('settings')}
        onApplyToEntry={handleApplyReceiptToEntry}
        onSaveDirect={handleSaveReceiptDirect}
      />

      <CsvImportModal
        open={csvModalOpen}
        categories={categories}
        onClose={() => setCsvModalOpen(false)}
        onCommitted={async (inserted, skipped) => {
          await loadBootstrap(true);
          showToast(`CSVを ${inserted}件 取り込みました（重複スキップ ${skipped}件）`);
        }}
      />

      <IdleWarningModal
        open={idleWarningOpen}
        remainingSec={idleRemainingSec}
        warningTotalSec={Math.max(1, Math.round(sessionConfig.idleWarningMs / 1000))}
        extending={extendingSession}
        onExtend={handleExtendSession}
        onLogoutNow={handleLogout}
      />

      {toast && <Toast message={toast.message} onUndo={toast.undoTx ? () => void handleUndoDelete() : null} />}
    </div>
  );
};
