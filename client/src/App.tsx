import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { buildDraftFromTx, EntrySheet, type EntryDraft } from './components/EntrySheet';
import { Icon } from './components/Icons';
import { RakutenImportModal } from './components/RakutenImportModal';
import { ReceiptScanModal } from './components/ReceiptScanModal';
import { Toast } from './components/Toast';
import type {
  AppTab,
  Category,
  GeminiSettings,
  PaymentMethodId,
  ReceiptScanResult,
  RecurringTemplate,
  ThemePreference,
  Transaction,
  TxType,
  UserInfo
} from './types';
import { formatMonthLabel, formatShortMonth, getTodayJst, shiftMonth } from './utils';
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
  const [rakutenModalOpen, setRakutenModalOpen] = useState(false);

  const [toast, setToast] = useState<{ message: string; undoTx?: Transaction | null } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastAutoSyncRef = useRef<number>(0);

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
      lastAutoSyncRef.current = Date.now();
    } catch (err) {
      if (!quiet) {
        showToast(err instanceof Error ? err.message : '同期に失敗しました');
      }
    } finally {
      if (!quiet) setSyncing(false);
    }
  }, [showToast]);

  useEffect(() => {
    void (async () => {
      try {
        const status = await api.authStatus();
        setInitialized(status.initialized);
        if (status.authenticated && status.user) {
          await loadBootstrap(true);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, [loadBootstrap]);

  // Automatic multi-device background refresh when returning to tab/app
  useEffect(() => {
    if (!user) return;
    const syncIfStale = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastAutoSyncRef.current < 5000) return;
      void loadBootstrap(true);
    };
    window.addEventListener('focus', syncIfStale);
    document.addEventListener('visibilitychange', syncIfStale);
    return () => {
      window.removeEventListener('focus', syncIfStale);
      document.removeEventListener('visibilitychange', syncIfStale);
    };
  }, [user, loadBootstrap]);

  const handleAuthenticated = async () => {
    setInitialized(true);
    await loadBootstrap(false);
    showToast('同期が完了しました');
  };

  const handleLogout = async () => {
    await api.logout().catch(() => undefined);
    setUser(null);
    setTransactions([]);
    setCategories([]);
    setRecurringTemplates([]);
    setActiveTab('home');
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
    source: 'manual' | 'receipt' | 'rakuten_csv' | 'recurring';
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
      source: (item.source as 'manual' | 'receipt' | 'rakuten_csv' | 'recurring') || 'manual'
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
        <AuthView initialized={initialized} onAuthenticated={handleAuthenticated} />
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

        <div style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }} className="stack-xs">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 6px' }}>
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
          </div>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setActiveMonth(m => shiftMonth(m, -1))}
              className="btn-secondary"
              style={{ padding: 8 }}
              aria-label="前の月"
            >
              <Icon name="chevLeft" size={16} />
            </button>
            <span className="text-sm font-bold num" style={{ minWidth: 96, textAlign: 'center' }}>
              {formatMonthLabel(activeMonth)}
            </span>
            <button
              type="button"
              onClick={() => setActiveMonth(m => shiftMonth(m, 1))}
              className="btn-secondary"
              style={{ padding: 8 }}
              aria-label="次の月"
            >
              <Icon name="chevRight" size={16} />
            </button>
          </div>

          <div className="row-wrap">
            <button type="button" onClick={() => setReceiptModalOpen(true)} className="btn-secondary text-xs">
              <Icon name="camera" size={14} /> レシート撮影
            </button>
            <button type="button" onClick={() => setRakutenModalOpen(true)} className="btn-secondary text-xs">
              <Icon name="card" size={14} /> 楽天CSV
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

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              backgroundColor: 'var(--content)',
              border: '1px solid var(--border)',
              borderRadius: 999,
              padding: '3px 6px'
            }}
          >
            <button
              type="button"
              onClick={() => setActiveMonth(m => shiftMonth(m, -1))}
              className="btn-ghost"
              style={{ padding: 4 }}
              aria-label="前の月"
            >
              <Icon name="chevLeft" size={15} />
            </button>
            <span className="text-xs font-bold num" style={{ padding: '0 4px' }}>
              {formatMonthLabel(activeMonth)}
            </span>
            <button
              type="button"
              onClick={() => setActiveMonth(m => shiftMonth(m, 1))}
              className="btn-ghost"
              style={{ padding: 4 }}
              aria-label="次の月"
            >
              <Icon name="chevRight" size={15} />
            </button>
          </div>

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
                onOpenRakutenImport={() => setRakutenModalOpen(true)}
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
                onOpenRakutenImport={() => setRakutenModalOpen(true)}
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

      <RakutenImportModal
        open={rakutenModalOpen}
        categories={categories}
        onClose={() => setRakutenModalOpen(false)}
        onCommitted={async (inserted, skipped) => {
          await loadBootstrap(true);
          showToast(`楽天CSVを ${inserted}件 取り込みました（重複スキップ ${skipped}件）`);
        }}
      />

      {toast && <Toast message={toast.message} onUndo={toast.undoTx ? () => void handleUndoDelete() : null} />}
    </div>
  );
};
