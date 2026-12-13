import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth } from '../auth.js';
import {
  getCategoriesForUser,
  getJstNowIso,
  getRecurringForUser,
  getTransactionsForUser
} from '../db.js';
import { parseRakutenCsv } from '../rakutenCsv.js';

const previewSchema = z.object({
  filename: z.string().max(160).optional(),
  contentBase64: z.string().min(1, 'CSVファイルが空です')
});

const commitSchema = z.object({
  items: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        type: z.enum(['expense', 'income']),
        categoryId: z.string().min(1).max(60),
        amount: z.number().int().positive().max(100_000_000),
        paymentMethod: z.enum(['card', 'paypay', 'ic', 'bank', 'cash']).default('card'),
        memo: z.string().max(160),
        importHash: z.string().min(16).max(128)
      })
    )
    .min(1, '取り込む明細を1件以上選択してください')
    .max(2000)
});

const PAYMENT_NAMES: Record<string, string> = {
  card: 'クレジットカード',
  paypay: 'QR決済 (PayPay等)',
  ic: '交通系IC',
  bank: '銀行口座',
  cash: '現金'
};

export function createImportExportRouter(db: DatabaseSync) {
  const router = express.Router();
  router.use(requireAuth(db));

  const handlePreview: express.RequestHandler = (req, res) => {
    const auth = req.auth!;
    const parsed = previewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'CSVデータが不正です。' });
      return;
    }

    const base64Clean = parsed.data.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'CSVファイルサイズが不正です（5MB以下にしてください）。' });
      return;
    }

    const hashRows = db
      .prepare(`SELECT import_hash FROM transactions WHERE user_id = ? AND import_hash IS NOT NULL`)
      .all(auth.userId) as Array<{ import_hash?: unknown }>;
    const existingHashes = new Set(hashRows.map(r => String(r.import_hash)));
    const categories = getCategoriesForUser(db, auth.userId);

    try {
      const result = parseRakutenCsv(buffer, existingHashes, categories);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'CSVの解析に失敗しました。';
      res.status(400).json({ error: msg });
    }
  };

  const handleCommit: express.RequestHandler = (req, res) => {
    const auth = req.auth!;
    const parsed = commitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '取り込みデータが不正です。' });
      return;
    }

    const categories = getCategoriesForUser(db, auth.userId);
    const validCatIds = new Set(categories.map(c => c.id));
    const nowIso = getJstNowIso();

    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO transactions (
        id, user_id, date, type, category_id, amount, payment_method, memo, source, recurring_id, import_hash, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'csv_import', NULL, ?, ?, ?)
    `);

    let insertedCount = 0;
    let skippedCount = 0;

    db.exec('BEGIN');
    try {
      for (const item of parsed.data.items) {
        const safeCat = validCatIds.has(item.categoryId) ? item.categoryId : item.type === 'income' ? 'other_inc' : 'other';
        const info = insertStmt.run(
          'tx_' + crypto.randomUUID(),
          auth.userId,
          item.date,
          item.type,
          safeCat,
          item.amount,
          item.paymentMethod,
          item.memo.trim(),
          item.importHash,
          nowIso,
          nowIso
        );
        if (info.changes > 0) insertedCount++;
        else skippedCount++;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json({
      insertedCount,
      skippedCount,
      transactions: getTransactionsForUser(db, auth.userId)
    });
  };

  router.post('/import/csv/preview', handlePreview);
  router.post('/import/csv/commit', handleCommit);
  router.post('/import/rakuten/preview', handlePreview);
  router.post('/import/rakuten/commit', handleCommit);

  router.get('/export/csv', (req, res) => {
    const auth = req.auth!;
    const categories = getCategoriesForUser(db, auth.userId);
    const catMap = new Map(categories.map(c => [c.id, c.name]));
    const transactions = getTransactionsForUser(db, auth.userId);

    const header = ['日付', '種別', 'カテゴリ', '金額', '支払い方法', 'メモ', '登録元'];
    const lines = transactions.map(t => {
      const cols = [
        t.date,
        t.type === 'income' ? '収入' : '支出',
        catMap.get(t.categoryId) || t.categoryId,
        String(t.amount),
        PAYMENT_NAMES[t.paymentMethod] || t.paymentMethod,
        t.memo,
        t.source
      ];
      return cols.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
    });

    const csv = '\uFEFF' + [header.join(','), ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kakei-export.csv"');
    res.send(csv);
  });

  router.get('/export/json', (req, res) => {
    const auth = req.auth!;
    const payload = {
      exportedAt: getJstNowIso(),
      version: 1,
      categories: getCategoriesForUser(db, auth.userId),
      recurringTemplates: getRecurringForUser(db, auth.userId),
      transactions: getTransactionsForUser(db, auth.userId)
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kakei-backup.json"');
    res.send(JSON.stringify(payload, null, 2));
  });

  return router;
}
