import crypto from 'node:crypto';
import type { CategoryRow } from './db.js';

export interface ParsedRakutenItem {
  rowIndex: number;
  date: string;
  originalDate: string;
  type: 'expense' | 'income';
  categoryId: string;
  amount: number;
  paymentMethod: 'card';
  memo: string;
  rawMerchant: string;
  importHash: string;
  isDuplicate: boolean;
}

export interface RakutenCsvParseResult {
  encoding: 'utf-8' | 'shift_jis';
  totalRows: number;
  duplicateCount: number;
  items: ParsedRakutenItem[];
}

export function decodeCsvBuffer(buffer: Buffer): { text: string; encoding: 'utf-8' | 'shift_jis' } {
  const hasUtf8Bom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
  const slice = hasUtf8Bom ? buffer.subarray(3) : buffer;

  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(slice);
    return { text, encoding: 'utf-8' };
  } catch {
    const text = new TextDecoder('shift_jis').decode(buffer);
    return { text, encoding: 'shift_jis' };
  }
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function normalizeDate(raw: string): string | null {
  const cleaned = raw.trim();
  const m = cleaned.match(/^(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})日?$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[¥￥,\s円]/g, '').trim();
  if (!cleaned || !/^-?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isSafeInteger(n) ? n : null;
}

export function categorizeMerchant(merchantNormalized: string, validExpenseCategoryIds: Set<string>): string {
  const upper = merchantNormalized.toUpperCase();

  const pick = (candidate: string) => {
    if (validExpenseCategoryIds.has(candidate)) return candidate;
    if (validExpenseCategoryIds.has('other')) return 'other';
    return Array.from(validExpenseCategoryIds)[0] || 'other';
  };

  // Fixed / Utilities / Telecom
  if (/(電力|ガス|水道|NTT|ドコモ|DOCOMO|KDDI|AU携帯|UQモバイル|ソフトバンク|SOFTBANK|ワイモバイル|楽天モバイル|POVO|AHAMO|NURO|光回線|NHK|家賃|管理費|保険)/.test(upper)) {
    return pick('fixed');
  }

  // Transport / Travel transit
  if (/(SUICA|PASMO|ICOCA|JR|東京メトロ|メトロ|東急|小田急|京王|西武|東武|相鉄|阪急|阪神|近鉄|名鉄|バス|タクシー|ETC|高速道路|NEXCO|ガソリン|ENEOS|出光|コスモ石油|タイムズ|駐車場|JAL|ANA|新幹線|えきねっと)/.test(upper)) {
    return pick('transport');
  }

  // Dining / Cafe / Food delivery
  if (/(スターバックス|スタバ|STARBUCKS|ドトール|タリーズ|コメダ|カフェ|珈琲|コーヒー|マクドナルド|モスバーガー|ケンタッキー|すき家|吉野家|松屋|サイゼリヤ|ガスト|デニーズ|スシロー|くら寿司|はま寿司|丸亀製麺|ラーメン|居酒屋|レストラン|焼肉|ランチ|UBER\s*EATS|出前館)/.test(upper)) {
    return pick('dining');
  }

  // Food / Supermarkets / Convenience stores
  if (/(オーケー|OKストア|ライフ|成城石井|イオン|西友|SEIYU|イトーヨーカドー|マルエツ|サミット|ヤオコー|業務スーパー|マックスバリュ|東急ストア|まいばすけっと|セブン-イレブン|セブンイレブン|ファミリーマート|ローソン|ミニストップ|カルディ|KALDI|コープ|生協|スーパー|ベーカリー|精肉|鮮魚)/.test(upper)) {
    return pick('food');
  }

  // Daily goods / EC / Drugstore / Home center
  if (/(AMAZON|アマゾン|楽天市場|楽天ペイ|マツモトキヨシ|ウエルシア|スギ薬局|ツルハ|サンドラッグ|トモズ|ドラッグ|薬局|ダイソー|セリア|キャンドゥ|無印良品|ニトリ|IKEA|イケア|ユニクロ|UNIQLO|GU|カインズ|コーナン|ビバホーム|ドン・キホーテ|ヨドバシ|ビックカメラ)/.test(upper)) {
    return pick('daily');
  }

  // Hobby / Subscriptions / Entertainment / Books
  if (/(NETFLIX|ネットフリックス|SPOTIFY|APPLE|GOOGLE\s*ONE|GOOGLE\s*PLAY|YOUTUBE|DISNEY|HULU|U-NEXT|STEAM|NINTENDO|任天堂|PLAYSTATION|映画|TOHOシネマ|シネマ|紀伊國屋|丸善|ジュンク堂|TSUTAYA|BOOKOFF|楽天ブックス|楽天トラベル|じゃらん|ホテル|温泉|ジム)/.test(upper)) {
    return pick('hobby');
  }

  return pick('other');
}

export function parseRakutenCsv(
  buffer: Buffer,
  existingHashes: Set<string>,
  categories: CategoryRow[]
): RakutenCsvParseResult {
  const { text, encoding } = decodeCsvBuffer(buffer);
  const rows = parseCsvRows(text);

  let headerIdx = -1;
  let headers: string[] = [];

  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const normalizedRow = rows[i].map(cell => cell.replace(/\s+/g, '').normalize('NFKC'));
    const hasDate = normalizedRow.some(c => /(利用日|ご利用日|取引日|決済日|購入日|日付)/.test(c));
    const hasMerchantOrAmount = normalizedRow.some(c =>
      /(利用店名|ご利用店名|ご利用先|利用先|店名|摘要|内容|メモ|商品名|利用金額|ご利用金額|支払金額|お支払金額|支払総額|当月支払金額|金額|支出|出金)/.test(
        c
      )
    );
    if (hasDate && hasMerchantOrAmount) {
      headerIdx = i;
      headers = normalizedRow;
      break;
    }
  }

  let startRow = 0;
  let colDate = -1;
  let colMerchant = -1;
  let colAmount = -1;

  if (headerIdx !== -1) {
    startRow = headerIdx + 1;
    colDate = headers.findIndex(h => /(利用日|ご利用日|取引日|決済日|購入日|日付)/.test(h));
    colMerchant = headers.findIndex(h => /(利用店名|ご利用店名|ご利用先|利用先|店名|摘要|内容|メモ|商品名)/.test(h));
    colAmount = (() => {
      const exact = headers.findIndex(h => /^(利用金額|ご利用金額|支払金額|お支払金額|利用額|金額)$/.test(h));
      if (exact !== -1) return exact;
      const partial = headers.findIndex(h => /(利用金額|ご利用金額|支払金額|お支払金額|支払総額|当月支払金額|請求金額)/.test(h));
      if (partial !== -1) return partial;
      return headers.findIndex(h => /(金額|支出|出金)/.test(h));
    })();
  } else {
    // Support headerless CSVs (e.g., SMBC Vpass: YYYY/MM/DD,Merchant,Amount,...)
    for (let i = 0; i < Math.min(rows.length, 20); i++) {
      const r = rows[i];
      if (!r || r.length < 3) continue;
      if (normalizeDate(r[0] || '') && (r[1] || '').trim() !== '') {
        for (let c = 2; c < r.length; c++) {
          if (parseAmount(r[c] || '') !== null) {
            startRow = i;
            colDate = 0;
            colMerchant = 1;
            colAmount = c;
            break;
          }
        }
        if (colAmount !== -1) break;
      }
    }
  }

  if (colDate === -1 || colAmount === -1) {
    throw new Error('明細CSVの列（日付・店名・金額）を特定できませんでした。');
  }

  const validExpenseIds = new Set(categories.filter(c => c.type === 'expense').map(c => c.id));
  const validIncomeIds = new Set(categories.filter(c => c.type === 'income').map(c => c.id));
  const fallbackIncomeCat = validIncomeIds.has('other_inc') ? 'other_inc' : Array.from(validIncomeIds)[0] || 'other_inc';

  const occurrenceCounter = new Map<string, number>();
  const items: ParsedRakutenItem[] = [];

  for (let r = startRow; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;
    const date = normalizeDate(row[colDate] || '');
    if (!date) continue;

    const parsedAmount = parseAmount(row[colAmount] || '');
    if (parsedAmount === null || parsedAmount === 0) continue;

    const rawMerchant = colMerchant !== -1 ? (row[colMerchant] || '').trim() : '明細利用';
    const normalizedMerchant = (rawMerchant || '明細利用').replace(/\s+/g, ' ').trim().normalize('NFKC');

    const type: 'expense' | 'income' = parsedAmount < 0 ? 'income' : 'expense';
    const amount = Math.abs(parsedAmount);
    const categoryId =
      type === 'income' ? fallbackIncomeCat : categorizeMerchant(normalizedMerchant, validExpenseIds);

    const baseKey = `rakuten|${date}|${type}|${amount}|${normalizedMerchant}`;
    const occ = occurrenceCounter.get(baseKey) || 0;
    occurrenceCounter.set(baseKey, occ + 1);

    const importHash = crypto.createHash('sha256').update(`${baseKey}|${occ}`).digest('hex');
    const isDuplicate = existingHashes.has(importHash);

    items.push({
      rowIndex: r + 1,
      date,
      originalDate: date,
      type,
      categoryId,
      amount,
      paymentMethod: 'card',
      memo: normalizedMerchant,
      rawMerchant,
      importHash,
      isDuplicate
    });
  }

  if (items.length === 0) {
    throw new Error('取り込み可能な明細行が見つかりませんでした。');
  }

  const duplicateCount = items.filter(i => i.isDuplicate).length;
  return {
    encoding,
    totalRows: items.length,
    duplicateCount,
    items
  };
}
