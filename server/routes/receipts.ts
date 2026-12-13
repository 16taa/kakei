import express from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { requireAuth } from '../auth.js';
import { getCategoriesForUser, getSetting } from '../db.js';
import { scanReceiptWithGemini } from '../geminiReceipt.js';

const scanSchema = z.object({
  mimeType: z.string().trim().min(1),
  imageBase64: z.string().min(10, 'レシート画像が空です')
});

export function createReceiptsRouter(db: DatabaseSync) {
  const router = express.Router();
  router.use(requireAuth(db));

  router.post('/scan', async (req, res) => {
    const auth = req.auth!;
    const parsed = scanSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'レシート画像を指定してください。' });
      return;
    }

    const dbKey = getSetting(db, auth.userId, 'gemini_api_key');
    const envKey = (process.env.GEMINI_API_KEY || '').trim();
    const apiKey = dbKey || envKey;

    if (!apiKey) {
      res.status(400).json({
        code: 'GEMINI_NOT_CONFIGURED',
        error: 'Gemini APIキーが未設定です。設定画面（または .env）にAPIキーを設定してください。'
      });
      return;
    }

    const dbModel = getSetting(db, auth.userId, 'gemini_model');
    const envModel = (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim() || 'gemini-3.8-flash';
    const model = dbModel || envModel;
    const categories = getCategoriesForUser(db, auth.userId);

    try {
      const receipt = await scanReceiptWithGemini({
        apiKey,
        model,
        mimeType: parsed.data.mimeType,
        imageBase64: parsed.data.imageBase64,
        categories
      });
      res.json({ receipt, model });
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
          ? ((err as { status: number }).status)
          : 500;
      const message = err instanceof Error ? err.message : 'レシート解析中にエラーが発生しました。';
      res.status(status).json({ error: message });
    }
  });

  return router;
}
