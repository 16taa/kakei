import type { CategoryRow } from './db.js';
import { getJstToday } from './db.js';

export interface ReceiptScanInput {
  apiKey: string;
  model: string;
  mimeType: string;
  imageBase64: string;
  categories: CategoryRow[];
}

export interface ReceiptScanOutput {
  date: string;
  storeName: string;
  totalAmount: number;
  categoryId: string;
  paymentMethod: 'card' | 'paypay' | 'ic' | 'cash' | 'bank';
  items: Array<{ name: string; price: number }>;
  notes: string;
}

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_PAYMENTS = new Set(['card', 'paypay', 'ic', 'cash', 'bank']);

export async function scanReceiptWithGemini(input: ReceiptScanInput): Promise<ReceiptScanOutput> {
  const { apiKey, model, mimeType, imageBase64, categories } = input;

  if (!ALLOWED_MIMES.has(mimeType)) {
    throw Object.assign(new Error('対応している画像形式は JPEG / PNG / WebP のみです。'), { status: 400 });
  }

  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
  const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > 10 * 1024 * 1024) {
    throw Object.assign(new Error('画像サイズは 10MB 以下にしてください。'), { status: 400 });
  }

  const expenseCategories = categories.filter(c => c.type === 'expense');
  const categoryListText = expenseCategories.map(c => `- ${c.id}: ${c.name}`).join('\n');
  const validCategoryIds = new Set(expenseCategories.map(c => c.id));
  const today = getJstToday();

  const prompt = [
    'あなたは日本のレシート・領収書を読み取る家計簿アシスタントです。',
    '画像から購入日、店名、税込の合計支払金額、最適なカテゴリID、支払い方法、主な明細品目をJSONで抽出してください。',
    '',
    'ルール:',
    `- date: YYYY-MM-DD形式。不明または読めない場合は "${today}" を返す。`,
    '- storeName: 店名・サービス名のみ簡潔に（例: "オーケー 港北店", "スターバックス"）。',
    '- totalAmount: 実際に支払った税込合計金額（整数、円）。「お預り」「お釣り」「小計」ではなく最終的な「合計」「お買上計」を選ぶこと。',
    `- categoryId: 必ず以下のカテゴリIDのいずれか1つを選ぶこと:\n${categoryListText}`,
    '- paymentMethod: クレジット/VISA/Mastercard等なら "card"、PayPay/楽天ペイ/d払い/QR決済なら "paypay"、Suica/PASMO/交通系ICなら "ic"、銀行振込/口座引落なら "bank"、現金または不明なら "cash"。',
    '- items: 読み取れた主な商品（最大12件、name と price の整数）。合計との一致は必須ではありません。',
    '- notes: 割引や軽減税率などの補足が1行あれば記載、なければ空文字。'
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: cleanBase64
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            date: { type: 'STRING' },
            storeName: { type: 'STRING' },
            totalAmount: { type: 'INTEGER' },
            categoryId: { type: 'STRING' },
            paymentMethod: { type: 'STRING' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  name: { type: 'STRING' },
                  price: { type: 'INTEGER' }
                },
                required: ['name', 'price']
              }
            },
            notes: { type: 'STRING' }
          },
          required: ['date', 'storeName', 'totalAmount', 'categoryId', 'paymentMethod']
        }
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if (response.status === 401 || response.status === 403) {
      throw Object.assign(new Error('Gemini APIキーが無効または権限がありません。設定画面のAPIキーを確認してください。'), {
        status: 400
      });
    }
    if (response.status === 429) {
      throw Object.assign(new Error('Gemini APIのリクエスト上限（レート制限）に達しました。少し待ってから再試行してください。'), {
        status: 429
      });
    }
    throw Object.assign(new Error(`Gemini API エラー (${response.status}): ${errText.slice(0, 180)}`), {
      status: 502
    });
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw Object.assign(new Error('レシートを読み取れませんでした。明るい場所で文字がはっきり写るように撮影してください。'), {
      status: 422
    });
  }

  let parsed: Record<string, unknown>;
  try {
    const stripped = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(stripped) as Record<string, unknown>;
  } catch {
    throw Object.assign(new Error('読み取り結果の解析に失敗しました。もう一度撮影してください。'), { status: 422 });
  }

  const rawDate = typeof parsed.date === 'string' ? parsed.date.trim() : '';
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;
  const rawTotal = Math.round(Number(parsed.totalAmount) || 0);
  const safeTotal = rawTotal > 0 ? rawTotal : 0;
  const rawCat = typeof parsed.categoryId === 'string' ? parsed.categoryId.trim() : '';
  const safeCat = validCategoryIds.has(rawCat) ? rawCat : validCategoryIds.has('other') ? 'other' : expenseCategories[0]?.id || 'other';
  const rawPay = typeof parsed.paymentMethod === 'string' ? parsed.paymentMethod.trim() : 'cash';
  const safePay = (VALID_PAYMENTS.has(rawPay) ? rawPay : 'cash') as ReceiptScanOutput['paymentMethod'];

  const safeItems: Array<{ name: string; price: number }> = Array.isArray(parsed.items)
    ? parsed.items
        .slice(0, 12)
        .map(it => {
          const obj = it as Record<string, unknown>;
          return {
            name: typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '',
            price: Math.round(Number(obj.price) || 0)
          };
        })
        .filter(it => it.name.length > 0)
    : [];

  return {
    date: safeDate,
    storeName: typeof parsed.storeName === 'string' && parsed.storeName.trim() ? parsed.storeName.trim().slice(0, 80) : 'レシート購入',
    totalAmount: safeTotal,
    categoryId: safeCat,
    paymentMethod: safePay,
    items: safeItems,
    notes: typeof parsed.notes === 'string' ? parsed.notes.trim().slice(0, 120) : ''
  };
}
