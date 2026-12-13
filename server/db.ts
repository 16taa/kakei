import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface CategoryRow {
  id: string;
  userId: number;
  type: 'expense' | 'income';
  name: string;
  colorToken: string;
  icon: string;
  sortOrder: number;
  monthlyBudget: number;
}

export interface TransactionRow {
  id: string;
  userId: number;
  date: string;
  type: 'expense' | 'income';
  categoryId: string;
  amount: number;
  paymentMethod: string;
  memo: string;
  source: string;
  recurringId: string | null;
  importHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringTemplateRow {
  id: string;
  userId: number;
  type: 'expense' | 'income';
  categoryId: string;
  amount: number;
  paymentMethod: string;
  memo: string;
  dayOfMonth: number;
  active: number;
}

export function getJstToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function getJstNowIso(): string {
  return new Date().toISOString();
}

export function openDatabase(dbPath?: string): DatabaseSync {
  const resolved = dbPath || path.join(process.env.DATA_DIR || './data', 'kakei.db');
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new DatabaseSync(resolved);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_label TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      name TEXT NOT NULL,
      color_token TEXT NOT NULL,
      icon TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      monthly_budget INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      category_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      payment_method TEXT NOT NULL,
      memo TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'manual',
      recurring_id TEXT,
      import_hash TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_user_import_hash
      ON transactions(user_id, import_hash)
      WHERE import_hash IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_tx_user_date
      ON transactions(user_id, date DESC);

    CREATE TABLE IF NOT EXISTS recurring_templates (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('expense', 'income')),
      category_id TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount > 0),
      payment_method TEXT NOT NULL,
      memo TEXT NOT NULL,
      day_of_month INTEGER NOT NULL CHECK(day_of_month BETWEEN 1 AND 31),
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, key)
    );
  `);

  return db;
}

function shiftMonthString(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

function clampDayInMonth(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number);
  const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const clamped = Math.min(Math.max(1, day), maxDay);
  return `${ym}-${String(clamped).padStart(2, '0')}`;
}

export function seedDefaultUserData(db: DatabaseSync, userId: number, includeSampleData: boolean): void {
  const defaultCategories = [
    { id: 'food', type: 'expense', name: '食費', colorToken: '--chart-1', icon: 'cart', sortOrder: 1, monthlyBudget: 45000 },
    { id: 'dining', type: 'expense', name: '外食・カフェ', colorToken: '--chart-2', icon: 'coffee', sortOrder: 2, monthlyBudget: 20000 },
    { id: 'daily', type: 'expense', name: '日用品', colorToken: '--chart-3', icon: 'bag', sortOrder: 3, monthlyBudget: 15000 },
    { id: 'transport', type: 'expense', name: '交通費', colorToken: '--chart-4', icon: 'train', sortOrder: 4, monthlyBudget: 12000 },
    { id: 'fixed', type: 'expense', name: '固定費・住居', colorToken: '--chart-5', icon: 'home', sortOrder: 5, monthlyBudget: 115000 },
    { id: 'hobby', type: 'expense', name: '趣味・娯楽', colorToken: '--chart-6', icon: 'sparkles', sortOrder: 6, monthlyBudget: 25000 },
    { id: 'other', type: 'expense', name: 'その他', colorToken: '--muted-foreground', icon: 'tag', sortOrder: 7, monthlyBudget: 18000 },
    { id: 'salary', type: 'income', name: '給与', colorToken: '--success', icon: 'wallet', sortOrder: 1, monthlyBudget: 0 },
    { id: 'side', type: 'income', name: '副業・臨時', colorToken: '--chart-1', icon: 'sparkles', sortOrder: 2, monthlyBudget: 0 },
    { id: 'other_inc', type: 'income', name: 'その他収入', colorToken: '--chart-3', icon: 'plus', sortOrder: 3, monthlyBudget: 0 }
  ];

  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (id, user_id, type, name, color_token, icon, sort_order, monthly_budget)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const c of defaultCategories) {
    insertCat.run(c.id, userId, c.type, c.name, c.colorToken, c.icon, c.sortOrder, c.monthlyBudget);
  }

  const defaultRecurring = [
    { id: `rec_${userId}_rent`, type: 'expense', categoryId: 'fixed', amount: 88000, paymentMethod: 'bank', memo: '家賃', dayOfMonth: 1 },
    { id: `rec_${userId}_util`, type: 'expense', categoryId: 'fixed', amount: 19800, paymentMethod: 'card', memo: '通信・光熱費', dayOfMonth: 5 },
    { id: `rec_${userId}_sub`, type: 'expense', categoryId: 'hobby', amount: 3200, paymentMethod: 'card', memo: 'サブスク合計', dayOfMonth: 10 },
    { id: `rec_${userId}_salary`, type: 'income', categoryId: 'salary', amount: 310000, paymentMethod: 'bank', memo: '給与振込', dayOfMonth: 10 }
  ];

  const insertRec = db.prepare(`
    INSERT OR IGNORE INTO recurring_templates (id, user_id, type, category_id, amount, payment_method, memo, day_of_month, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const r of defaultRecurring) {
    insertRec.run(r.id, userId, r.type, r.categoryId, r.amount, r.paymentMethod, r.memo, r.dayOfMonth);
  }

  if (!includeSampleData) return;

  const today = getJstToday();
  const curMonth = today.slice(0, 7);
  const curDay = Math.min(Number(today.slice(8, 10)) || 13, 28);
  const nowIso = getJstNowIso();

  const insertTx = db.prepare(`
    INSERT INTO transactions (id, user_id, date, type, category_id, amount, payment_method, memo, source, recurring_id, import_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `);

  const addSample = (
    ym: string,
    day: number,
    type: 'expense' | 'income',
    categoryId: string,
    amount: number,
    paymentMethod: string,
    memo: string,
    source = 'manual',
    recurringId: string | null = null
  ) => {
    insertTx.run(
      'tx_' + crypto.randomUUID(),
      userId,
      clampDayInMonth(ym, day),
      type,
      categoryId,
      amount,
      paymentMethod,
      memo,
      source,
      recurringId,
      nowIso,
      nowIso
    );
  };

  // Current month sample items (up to curDay; leave rec_sub unbooked so 1-tap booking can be tested)
  addSample(curMonth, curDay, 'expense', 'food', 3480, 'paypay', 'オーケーストア 食材まとめ買い', 'receipt');
  addSample(curMonth, curDay, 'expense', 'dining', 680, 'ic', 'スターバックス カフェラテ');
  addSample(curMonth, Math.max(1, curDay - 1), 'expense', 'hobby', 2400, 'card', '映画鑑賞＆パンフレット', 'rakuten_csv');
  addSample(curMonth, Math.max(1, curDay - 2), 'expense', 'dining', 1250, 'paypay', 'ランチ 定食屋');
  addSample(curMonth, 10, 'income', 'salary', 310000, 'bank', '給与振込', 'manual', `rec_${userId}_salary`);
  addSample(curMonth, Math.max(1, curDay - 3), 'expense', 'daily', 2980, 'card', 'Amazon 日用品・洗剤', 'rakuten_csv');
  addSample(curMonth, Math.max(1, curDay - 4), 'expense', 'food', 2840, 'card', 'ライフ スーパー', 'rakuten_csv');
  addSample(curMonth, Math.max(1, curDay - 5), 'expense', 'transport', 3000, 'ic', 'モバイルSuicaチャージ');
  addSample(curMonth, Math.max(1, curDay - 6), 'expense', 'dining', 4200, 'card', '友人と週末ディナー', 'rakuten_csv');
  addSample(curMonth, Math.max(1, curDay - 6), 'income', 'side', 24000, 'bank', '副業報酬');
  addSample(curMonth, 5, 'expense', 'fixed', 19800, 'card', '通信・光熱費', 'manual', `rec_${userId}_util`);
  addSample(curMonth, 1, 'expense', 'fixed', 88000, 'bank', '家賃', 'manual', `rec_${userId}_rent`);

  // Past 5 months for 6-month analytics chart
  const pastSpecs = [
    { delta: -1, salary: 310000, fixed: 109400, food: 38800, dining: 8900, daily: 9400, hobby: 15000, transport: 8400 },
    { delta: -2, salary: 328000, fixed: 109000, food: 38500, dining: 16400, daily: 14800, hobby: 22100, transport: 7200 },
    { delta: -3, salary: 305000, fixed: 111200, food: 36900, dining: 18500, daily: 8200, hobby: 19400, transport: 6800 },
    { delta: -4, salary: 335000, fixed: 113400, food: 41000, dining: 21500, daily: 10200, hobby: 42000, transport: 9500 },
    { delta: -5, salary: 305000, fixed: 108500, food: 35800, dining: 11200, daily: 16200, hobby: 18900, transport: 7100 }
  ];

  for (const s of pastSpecs) {
    const ym = shiftMonthString(curMonth, s.delta);
    addSample(ym, 10, 'income', 'salary', s.salary, 'bank', '給与振込');
    addSample(ym, 1, 'expense', 'fixed', s.fixed, 'bank', '家賃・光熱費');
    addSample(ym, 15, 'expense', 'food', s.food, 'paypay', '食料品まとめ');
    addSample(ym, 18, 'expense', 'dining', s.dining, 'card', '外食・カフェまとめ');
    addSample(ym, 20, 'expense', 'daily', s.daily, 'card', '日用品まとめ');
    addSample(ym, 23, 'expense', 'hobby', s.hobby, 'card', '趣味・レジャー');
    addSample(ym, 25, 'expense', 'transport', s.transport, 'ic', '交通費まとめ');
  }
}

export function getCategoriesForUser(db: DatabaseSync, userId: number): CategoryRow[] {
  const rows = db.prepare(`
    SELECT id, user_id, type, name, color_token, icon, sort_order, monthly_budget
    FROM categories
    WHERE user_id = ?
    ORDER BY type ASC, sort_order ASC, id ASC
  `).all(userId) as Array<Record<string, unknown>>;

  return rows.map(r => ({
    id: String(r.id),
    userId: Number(r.user_id),
    type: r.type as 'expense' | 'income',
    name: String(r.name),
    colorToken: String(r.color_token),
    icon: String(r.icon),
    sortOrder: Number(r.sort_order),
    monthlyBudget: Number(r.monthly_budget)
  }));
}

export function getTransactionsForUser(db: DatabaseSync, userId: number): TransactionRow[] {
  const rows = db.prepare(`
    SELECT id, user_id, date, type, category_id, amount, payment_method, memo, source, recurring_id, import_hash, created_at, updated_at
    FROM transactions
    WHERE user_id = ?
    ORDER BY date DESC, created_at DESC, id DESC
  `).all(userId) as Array<Record<string, unknown>>;

  return rows.map(r => ({
    id: String(r.id),
    userId: Number(r.user_id),
    date: String(r.date),
    type: r.type as 'expense' | 'income',
    categoryId: String(r.category_id),
    amount: Number(r.amount),
    paymentMethod: String(r.payment_method),
    memo: String(r.memo || ''),
    source: String(r.source || 'manual'),
    recurringId: r.recurring_id ? String(r.recurring_id) : null,
    importHash: r.import_hash ? String(r.import_hash) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  }));
}

export function getRecurringForUser(db: DatabaseSync, userId: number): RecurringTemplateRow[] {
  const rows = db.prepare(`
    SELECT id, user_id, type, category_id, amount, payment_method, memo, day_of_month, active
    FROM recurring_templates
    WHERE user_id = ? AND active = 1
    ORDER BY day_of_month ASC, id ASC
  `).all(userId) as Array<Record<string, unknown>>;

  return rows.map(r => ({
    id: String(r.id),
    userId: Number(r.user_id),
    type: r.type as 'expense' | 'income',
    categoryId: String(r.category_id),
    amount: Number(r.amount),
    paymentMethod: String(r.payment_method),
    memo: String(r.memo),
    dayOfMonth: Number(r.day_of_month),
    active: Number(r.active)
  }));
}

export function getSetting(db: DatabaseSync, userId: number, key: string): string | null {
  const row = db.prepare(`SELECT value FROM app_settings WHERE user_id = ? AND key = ?`).get(userId, key) as
    | { value?: unknown }
    | undefined;
  return row && typeof row.value === 'string' ? row.value : null;
}

export function setSetting(db: DatabaseSync, userId: number, key: string, value: string | null): void {
  if (value === null || value === '') {
    db.prepare(`DELETE FROM app_settings WHERE user_id = ? AND key = ?`).run(userId, key);
    return;
  }
  const now = getJstNowIso();
  db.prepare(`
    INSERT INTO app_settings (user_id, key, value, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(userId, key, value, now);
}
