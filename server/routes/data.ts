import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { getSessionIdleConfig, requireAuth } from '../auth.js';
import {
  getCategoriesForUser,
  getJstNowIso,
  getRecurringForUser,
  getSetting,
  getTransactionsForUser,
  setSetting
} from '../db.js';

const txSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日付は YYYY-MM-DD 形式で指定してください'),
  type: z.enum(['expense', 'income']),
  categoryId: z.string().trim().min(1).max(60),
  amount: z.number().int().positive('金額は1円以上の整数にしてください').max(100_000_000),
  paymentMethod: z.enum(['card', 'paypay', 'ic', 'bank', 'cash']),
  memo: z.string().max(160).optional().default(''),
  source: z.enum(['manual', 'receipt', 'csv_import', 'rakuten_csv', 'recurring']).optional().default('manual'),
  recurringId: z.string().max(80).nullable().optional().default(null)
});

const budgetSchema = z.object({
  monthlyBudget: z.number().int().min(0).max(100_000_000)
});

const categoryCreateSchema = z.object({
  type: z.enum(['expense', 'income']),
  name: z.string().trim().min(1, 'カテゴリ名を入力してください').max(30),
  colorToken: z
    .enum(['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6', '--success', '--muted-foreground'])
    .optional()
    .default('--chart-1'),
  icon: z.enum(['cart', 'coffee', 'bag', 'train', 'home', 'sparkles', 'tag', 'wallet', 'plus']).optional().default('tag'),
  monthlyBudget: z.number().int().min(0).max(100_000_000).optional().default(0)
});

const recurringCreateSchema = z.object({
  type: z.enum(['expense', 'income']),
  categoryId: z.string().trim().min(1).max(60),
  amount: z.number().int().positive().max(100_000_000),
  paymentMethod: z.enum(['card', 'paypay', 'ic', 'bank', 'cash']),
  memo: z.string().trim().min(1).max(80),
  dayOfMonth: z.number().int().min(1).max(31)
});

const geminiSettingsSchema = z.object({
  apiKey: z.string().trim().max(256).nullable().optional(),
  model: z.string().trim().min(1).max(100).optional()
});

function getGeminiStatus(db: DatabaseSync, userId: number) {
  const dbKey = getSetting(db, userId, 'gemini_api_key');
  const envKey = (process.env.GEMINI_API_KEY || '').trim();
  const dbModel = getSetting(db, userId, 'gemini_model');
  const defaultModel = (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim() || 'gemini-3.8-flash';

  return {
    geminiConfigured: Boolean(dbKey || envKey),
    geminiSource: dbKey ? 'db' : envKey ? 'env' : 'none',
    geminiModel: dbModel || defaultModel
  };
}

export function createDataRouter(db: DatabaseSync) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.get('/bootstrap', (req, res) => {
    const auth = req.auth!;
    const categories = getCategoriesForUser(db, auth.userId);
    const transactions = getTransactionsForUser(db, auth.userId);
    const recurringTemplates = getRecurringForUser(db, auth.userId);
    const gemini = getGeminiStatus(db, auth.userId);

    res.json({
      user: {
        id: auth.userId,
        email: auth.email,
        displayName: auth.displayName
      },
      categories,
      transactions,
      recurringTemplates,
      settings: gemini,
      syncedAt: getJstNowIso(),
      sessionConfig: getSessionIdleConfig()
    });
  });

  router.post('/transactions', (req, res) => {
    const auth = req.auth!;
    const parsed = txSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const d = parsed.data;
    const catExists = db
      .prepare(`SELECT id FROM categories WHERE user_id = ? AND id = ?`)
      .get(auth.userId, d.categoryId);
    if (!catExists) {
      res.status(400).json({ error: '指定されたカテゴリが見つかりません。' });
      return;
    }

    const id = 'tx_' + crypto.randomUUID();
    const nowIso = getJstNowIso();

    db.prepare(`
      INSERT INTO transactions (id, user_id, date, type, category_id, amount, payment_method, memo, source, recurring_id, import_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(id, auth.userId, d.date, d.type, d.categoryId, d.amount, d.paymentMethod, d.memo.trim(), d.source, d.recurringId || null, nowIso, nowIso);

    res.status(201).json({
      transaction: {
        id,
        userId: auth.userId,
        date: d.date,
        type: d.type,
        categoryId: d.categoryId,
        amount: d.amount,
        paymentMethod: d.paymentMethod,
        memo: d.memo.trim(),
        source: d.source,
        recurringId: d.recurringId || null,
        importHash: null,
        createdAt: nowIso,
        updatedAt: nowIso
      }
    });
  });

  router.put('/transactions/:id', (req, res) => {
    const auth = req.auth!;
    const id = String(req.params.id || '');
    const parsed = txSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const d = parsed.data;
    const nowIso = getJstNowIso();
    const info = db
      .prepare(`
        UPDATE transactions
        SET date = ?, type = ?, category_id = ?, amount = ?, payment_method = ?, memo = ?, updated_at = ?
        WHERE id = ? AND user_id = ?
      `)
      .run(d.date, d.type, d.categoryId, d.amount, d.paymentMethod, d.memo.trim(), nowIso, id, auth.userId);

    if (info.changes === 0) {
      res.status(404).json({ error: '対象の取引が見つかりません。' });
      return;
    }

    const updated = db
      .prepare(`SELECT id, user_id, date, type, category_id, amount, payment_method, memo, source, recurring_id, import_hash, created_at, updated_at FROM transactions WHERE id = ? AND user_id = ?`)
      .get(id, auth.userId) as Record<string, unknown>;

    res.json({
      transaction: {
        id: String(updated.id),
        userId: Number(updated.user_id),
        date: String(updated.date),
        type: updated.type as 'expense' | 'income',
        categoryId: String(updated.category_id),
        amount: Number(updated.amount),
        paymentMethod: String(updated.payment_method),
        memo: String(updated.memo || ''),
        source: String(updated.source || 'manual'),
        recurringId: updated.recurring_id ? String(updated.recurring_id) : null,
        importHash: updated.import_hash ? String(updated.import_hash) : null,
        createdAt: String(updated.created_at),
        updatedAt: String(updated.updated_at)
      }
    });
  });

  router.delete('/transactions/:id', (req, res) => {
    const auth = req.auth!;
    const id = String(req.params.id || '');
    const info = db.prepare(`DELETE FROM transactions WHERE id = ? AND user_id = ?`).run(id, auth.userId);
    if (info.changes === 0) {
      res.status(404).json({ error: '対象の取引が見つかりません。' });
      return;
    }
    res.json({ ok: true });
  });

  router.put('/categories/:id/budget', (req, res) => {
    const auth = req.auth!;
    const catId = String(req.params.id || '');
    const parsed = budgetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: '予算金額は0以上の整数で指定してください。' });
      return;
    }

    const info = db
      .prepare(`UPDATE categories SET monthly_budget = ? WHERE user_id = ? AND id = ?`)
      .run(parsed.data.monthlyBudget, auth.userId, catId);

    if (info.changes === 0) {
      res.status(404).json({ error: 'カテゴリが見つかりません。' });
      return;
    }
    res.json({ ok: true, monthlyBudget: parsed.data.monthlyBudget });
  });

  router.post('/categories', (req, res) => {
    const auth = req.auth!;
    const parsed = categoryCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const id = 'cat_' + crypto.randomBytes(5).toString('hex');
    const maxSort = db
      .prepare(`SELECT COALESCE(MAX(sort_order), 0) AS mx FROM categories WHERE user_id = ? AND type = ?`)
      .get(auth.userId, parsed.data.type) as { mx?: unknown };

    const sortOrder = Number(maxSort?.mx || 0) + 1;
    db.prepare(`
      INSERT INTO categories (id, user_id, type, name, color_token, icon, sort_order, monthly_budget)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, auth.userId, parsed.data.type, parsed.data.name, parsed.data.colorToken, parsed.data.icon, sortOrder, parsed.data.monthlyBudget);

    res.status(201).json({
      category: {
        id,
        userId: auth.userId,
        type: parsed.data.type,
        name: parsed.data.name,
        colorToken: parsed.data.colorToken,
        icon: parsed.data.icon,
        sortOrder,
        monthlyBudget: parsed.data.monthlyBudget
      }
    });
  });

  router.post('/recurring', (req, res) => {
    const auth = req.auth!;
    const parsed = recurringCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const id = 'rec_' + crypto.randomUUID();
    const d = parsed.data;
    db.prepare(`
      INSERT INTO recurring_templates (id, user_id, type, category_id, amount, payment_method, memo, day_of_month, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(id, auth.userId, d.type, d.categoryId, d.amount, d.paymentMethod, d.memo, d.dayOfMonth);

    res.status(201).json({
      recurringTemplate: {
        id,
        userId: auth.userId,
        type: d.type,
        categoryId: d.categoryId,
        amount: d.amount,
        paymentMethod: d.paymentMethod,
        memo: d.memo,
        dayOfMonth: d.dayOfMonth,
        active: 1
      }
    });
  });

  router.put('/recurring/:id', (req, res) => {
    const auth = req.auth!;
    const id = String(req.params.id || '');
    const parsed = recurringCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const d = parsed.data;
    const catExists = db
      .prepare(`SELECT id FROM categories WHERE user_id = ? AND id = ?`)
      .get(auth.userId, d.categoryId);
    if (!catExists) {
      res.status(400).json({ error: '指定されたカテゴリが見つかりません。' });
      return;
    }

    const info = db
      .prepare(`
        UPDATE recurring_templates
        SET type = ?, category_id = ?, amount = ?, payment_method = ?, memo = ?, day_of_month = ?
        WHERE id = ? AND user_id = ? AND active = 1
      `)
      .run(d.type, d.categoryId, d.amount, d.paymentMethod, d.memo, d.dayOfMonth, id, auth.userId);

    if (info.changes === 0) {
      res.status(404).json({ error: '固定費テンプレートが見つかりません。' });
      return;
    }

    res.json({
      recurringTemplate: {
        id,
        userId: auth.userId,
        type: d.type,
        categoryId: d.categoryId,
        amount: d.amount,
        paymentMethod: d.paymentMethod,
        memo: d.memo,
        dayOfMonth: d.dayOfMonth,
        active: 1
      }
    });
  });

  router.delete('/recurring/:id', (req, res) => {
    const auth = req.auth!;
    const id = String(req.params.id || '');
    const info = db
      .prepare(`DELETE FROM recurring_templates WHERE id = ? AND user_id = ?`)
      .run(id, auth.userId);
    if (info.changes === 0) {
      res.status(404).json({ error: '固定費テンプレートが見つかりません。' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/recurring/:id/book', (req, res) => {
    const auth = req.auth!;
    const id = String(req.params.id || '');
    const month = typeof req.body?.month === 'string' ? req.body.month.trim() : '';
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: '対象月は YYYY-MM 形式で指定してください。' });
      return;
    }

    const tpl = db
      .prepare(`SELECT id, type, category_id, amount, payment_method, memo, day_of_month FROM recurring_templates WHERE id = ? AND user_id = ? AND active = 1`)
      .get(id, auth.userId) as Record<string, unknown> | undefined;

    if (!tpl) {
      res.status(404).json({ error: '固定費テンプレートが見つかりません。' });
      return;
    }

    const [y, m] = month.split('-').map(Number);
    const maxDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const day = Math.min(Math.max(1, Number(tpl.day_of_month)), maxDay);
    const dateStr = `${month}-${String(day).padStart(2, '0')}`;
    const memoText = `${String(tpl.memo)}（${m}月分）`;
    const txId = 'tx_' + crypto.randomUUID();
    const nowIso = getJstNowIso();

    db.prepare(`
      INSERT INTO transactions (id, user_id, date, type, category_id, amount, payment_method, memo, source, recurring_id, import_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'recurring', ?, NULL, ?, ?)
    `).run(txId, auth.userId, dateStr, String(tpl.type), String(tpl.category_id), Number(tpl.amount), String(tpl.payment_method), memoText, id, nowIso, nowIso);

    res.status(201).json({
      transaction: {
        id: txId,
        userId: auth.userId,
        date: dateStr,
        type: String(tpl.type) as 'expense' | 'income',
        categoryId: String(tpl.category_id),
        amount: Number(tpl.amount),
        paymentMethod: String(tpl.payment_method),
        memo: memoText,
        source: 'recurring',
        recurringId: id,
        importHash: null,
        createdAt: nowIso,
        updatedAt: nowIso
      }
    });
  });

  router.put('/settings/gemini', (req, res) => {
    const auth = req.auth!;
    const parsed = geminiSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: '設定値が不正です。' });
      return;
    }

    if (parsed.data.apiKey !== undefined) {
      setSetting(db, auth.userId, 'gemini_api_key', parsed.data.apiKey ? parsed.data.apiKey : null);
    }
    if (parsed.data.model !== undefined) {
      setSetting(db, auth.userId, 'gemini_model', parsed.data.model);
    }

    res.json({ settings: getGeminiStatus(db, auth.userId) });
  });

  return router;
}
