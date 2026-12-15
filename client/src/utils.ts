import type { Category, PaymentMethodId, Transaction } from './types';

export const PAYMENT_METHODS: Array<{ id: PaymentMethodId; name: string; short: string }> = [
  { id: 'card', name: 'クレジットカード', short: 'クレカ' },
  { id: 'paypay', name: 'QR決済 (PayPay等)', short: 'QR決済' },
  { id: 'ic', name: '交通系IC', short: '交通系IC' },
  { id: 'bank', name: '銀行口座', short: '銀行口座' },
  { id: 'cash', name: '現金', short: '現金' }
];

export function getTodayJst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

export function getYesterdayJst(): string {
  const now = new Date();
  const yest = new Date(now.getTime() - 86400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(yest);
}

export function formatYen(amount: number, withSign = false): string {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n).toLocaleString('ja-JP');
  if (withSign) {
    if (n > 0) return '+¥' + abs;
    if (n < 0) return '-¥' + abs;
  }
  return (n < 0 ? '-¥' : '¥') + abs;
}

export function formatCompactYen(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  if (n >= 10000) {
    const man = n / 10000;
    return '¥' + (man >= 10 ? Math.round(man) : man.toFixed(1).replace(/\.0$/, '')) + '万';
  }
  if (n >= 1000) {
    return '¥' + (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  }
  return '¥' + n;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${y}年${m}月`;
}

export function formatShortMonth(ym: string): string {
  const [, m] = ym.split('-').map(Number);
  return `${m}月`;
}

export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function shiftDateByMonths(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const target = new Date(Date.UTC(y, m - 1 + delta, 1));
  const ny = target.getUTCFullYear();
  const nm = target.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${ny}-${String(nm).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function formatDateJp(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const days = ['日', '月', '火', '水', '木', '金', '土'];
  return `${m}月${d}日 (${days[dt.getUTCDay()]})`;
}

export function formatTimestampJst(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function getPaymentMeta(id: string) {
  return PAYMENT_METHODS.find(p => p.id === id) || PAYMENT_METHODS[0];
}

export function getTintClassForToken(colorToken: string): string {
  switch (colorToken) {
    case '--chart-1':
      return 'tint-chart-1';
    case '--chart-2':
      return 'tint-chart-2';
    case '--chart-3':
      return 'tint-chart-3';
    case '--chart-4':
      return 'tint-chart-4';
    case '--chart-5':
      return 'tint-chart-5';
    case '--chart-6':
      return 'tint-chart-6';
    case '--success':
      return 'tint-success';
    default:
      return 'tint-muted';
  }
}

export function summarizeMonth(transactions: Transaction[], ym: string) {
  const txs = transactions.filter(t => t.date.startsWith(ym));
  let income = 0;
  let expense = 0;
  const byCat: Record<string, number> = {};
  const byPay: Record<string, number> = {};

  for (const t of txs) {
    if (t.type === 'income') {
      income += t.amount;
    } else {
      expense += t.amount;
      byCat[t.categoryId] = (byCat[t.categoryId] || 0) + t.amount;
      byPay[t.paymentMethod] = (byPay[t.paymentMethod] || 0) + t.amount;
    }
  }
  return { txs, income, expense, net: income - expense, byCat, byPay };
}

export function findCategory(categories: Category[], id: string): Category {
  return (
    categories.find(c => c.id === id) ||
    categories[0] || {
      id: 'other',
      userId: 0,
      type: 'expense',
      name: 'その他',
      colorToken: '--muted-foreground',
      icon: 'tag',
      sortOrder: 99,
      monthlyBudget: 0
    }
  );
}

export function sourceLabel(source: string): string | null {
  if (source === 'receipt') return 'レシート';
  if (source === 'csv_import' || source === 'rakuten_csv') return 'CSV';
  if (source === 'recurring') return '固定費';
  return null;
}

export function parsePastedAmount(raw: string): string | null {
  const normalized = raw.normalize('NFKC').trim();
  if (!normalized) return null;

  const currencyMatch =
    normalized.match(/[¥￥]\s*[-+▲△]?\s*([0-9][0-9,]*(?:\.[0-9]+)?)/) ||
    normalized.match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*円/);
  const match = currencyMatch || normalized.match(/([0-9][0-9,]*(?:\.[0-9]+)?)/);
  if (!match) return null;

  const numStr = match[1].replace(/,/g, '');
  const parsed = Math.floor(Number(numStr));
  if (!Number.isFinite(parsed) || parsed < 0) return null;

  const digits = String(parsed);
  return digits.length > 8 ? digits.slice(0, 8) : digits;
}

export async function compressReceiptImage(file: File): Promise<{ mimeType: string; imageBase64: string; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('画像の読み込みに失敗しました。'));
      el.src = objectUrl;
    });

    const maxDim = 1600;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('画像処理に失敗しました。');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const base64 = dataUrl.split(',')[1] || '';
    return {
      mimeType: 'image/jpeg',
      imageBase64: base64,
      previewUrl: dataUrl
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('ファイルの読み込みに失敗しました。'));
    reader.readAsDataURL(file);
  });
}
