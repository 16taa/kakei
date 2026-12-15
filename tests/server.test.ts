import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { getSessionIdleConfig } from '../server/auth.js';
import { createApp } from '../server/index.js';
import { openDatabase, seedDefaultUserData, getCategoriesForUser } from '../server/db.js';
import { parseRakutenCsv } from '../server/rakutenCsv.js';
import { parsePastedAmount } from '../client/src/utils.ts';

function startTestServer() {
  const { app, db } = createApp({ dbPath: ':memory:' });
  return new Promise<{ baseUrl: string; close: () => Promise<void> }>(resolve => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Invalid address');
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>(res => {
            server.close(() => {
              db.close();
              res();
            });
          })
      });
    });
  });
}

function extractCookie(setCookieHeader: string | null): string {
  assert.ok(setCookieHeader, 'Expected Set-Cookie header');
  return setCookieHeader.split(';')[0];
}

// Helper: generate valid Shift-JIS bytes for Rakuten CSV test (half-width katakana + Japanese headers)
function buildShiftJisRakutenCsvBytes(): Buffer {
  // Header: "利用日","利用店名・商品名","利用者","支払方法","利用金額"
  // Row 1: "2026/12/10","ｽﾀｰﾊﾞｯｸｽ ｼﾌﾞﾔ","本人","1回払い","680"
  // Row 2: "2026/12/11","ｵｰｹｰｽﾄｱ ｺｳﾎｸ","本人","1回払い","3,480"
  // Row 3: "2026/12/12","ﾓﾊﾞｲﾙSUICAﾁｬｰｼﾞ","本人","1回払い","3000"
  // Row 4: "2026/12/12","ｷｬﾝｾﾙ返金","-","-","-1200"
  // Shift-JIS hex bytes for those exact strings:
  const lines = [
    // 利用日,利用店名,利用金額
    Buffer.from([
      0x97, 0x98, 0x97, 0x70, 0x93, 0xfa, 0x2c, // 利用日,
      0x97, 0x98, 0x97, 0x70, 0x93, 0x58, 0x96, 0xbc, 0x2c, // 利用店名,
      0x97, 0x98, 0x97, 0x70, 0x8b, 0xe0, 0x8a, 0x7a // 利用金額
    ]),
    // 2026/12/10,ｽﾀｰﾊﾞｯｸｽ,680
    Buffer.from([
      ...Buffer.from('2026/12/10,'),
      0xbd, 0xc0, 0xb0, 0xca, 0xde, 0xaf, 0xb8, 0xbd, // ｽﾀｰﾊﾞｯｸｽ
      ...Buffer.from(',680')
    ]),
    // 2026/12/11,"ｵｰｹｰｽﾄｱ","3,480"
    Buffer.from([
      ...Buffer.from('2026/12/11,"'),
      0xb5, 0xb0, 0xb9, 0xb0, 0xbd, 0xc4, 0xb1, // ｵｰｹｰｽﾄｱ
      ...Buffer.from('","3,480"')
    ]),
    // 2026/12/12,SUICA,-1200 (refund row)
    Buffer.from('2026/12/12,SUICA,3000'),
    Buffer.from('2026/12/12,REFUND,-1200')
  ];
  return Buffer.concat(lines.flatMap((b, i) => (i === 0 ? [b] : [Buffer.from('\r\n'), b])));
}

test('Rakuten CSV parser handles Shift-JIS half-width katakana, UTF-8 BOM, refunds, and duplicates', () => {
  const db = openDatabase(':memory:');
  db.prepare(`INSERT INTO users (email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)`).run(
    'test@example.com',
    'Tester',
    'hash',
    new Date().toISOString()
  );
  seedDefaultUserData(db, 1, false);
  const categories = getCategoriesForUser(db, 1);

  const sjisBuffer = buildShiftJisRakutenCsvBytes();
  const res = parseRakutenCsv(sjisBuffer, new Set(), categories);

  assert.equal(res.encoding, 'shift_jis');
  assert.equal(res.totalRows, 4);
  assert.equal(res.duplicateCount, 0);

  assert.equal(res.items[0].date, '2026-12-10');
  assert.equal(res.items[0].memo, 'スターバックス');
  assert.equal(res.items[0].categoryId, 'dining');
  assert.equal(res.items[0].amount, 680);

  assert.equal(res.items[1].memo, 'オーケーストア');
  assert.equal(res.items[1].categoryId, 'food');
  assert.equal(res.items[1].amount, 3480);

  assert.equal(res.items[2].categoryId, 'transport');
  assert.equal(res.items[2].amount, 3000);

  assert.equal(res.items[3].type, 'income');
  assert.equal(res.items[3].categoryId, 'other_inc');
  assert.equal(res.items[3].amount, 1200);

  // Check duplicate detection when hash exists
  const existing = new Set([res.items[0].importHash, res.items[1].importHash]);
  const res2 = parseRakutenCsv(sjisBuffer, existing, categories);
  assert.equal(res2.duplicateCount, 2);
  assert.equal(res2.items[0].isDuplicate, true);
  assert.equal(res2.items[2].isDuplicate, false);

  // Also test UTF-8 BOM
  const utf8Csv = Buffer.from('\uFEFF利用日,利用店名・商品名,利用金額\n2026/12/05,NETFLIX,"1,490"\n', 'utf-8');
  const resUtf8 = parseRakutenCsv(utf8Csv, new Set(), categories);
  assert.equal(resUtf8.encoding, 'utf-8');
  assert.equal(resUtf8.items[0].categoryId, 'hobby');
  assert.equal(resUtf8.items[0].amount, 1490);
  assert.equal(resUtf8.items[0].originalDate, '2026-12-05');

  // Headerless 3-column CSV (e.g. Vpass / bank style) + blank merchant fallback
  const headerlessCsv = Buffer.from('2026/12/15,AMAZON.CO.JP,1980\n2026/12/16,,500\n', 'utf-8');
  const resHeaderless = parseRakutenCsv(headerlessCsv, new Set(), categories);
  assert.equal(resHeaderless.totalRows, 2);
  assert.equal(resHeaderless.items[0].date, '2026-12-15');
  assert.equal(resHeaderless.items[0].memo, 'AMAZON.CO.JP');
  assert.equal(resHeaderless.items[0].amount, 1980);
  assert.equal(resHeaderless.items[1].memo, '明細利用');

  db.close();
});

test('Full backend API: multi-account auth, adaptive Secure cookie, CRUD, recurring update, CSV billing-date commit, and Gemini scan', async () => {
  const srv = await startTestServer();
  try {
    // 1. Auth status initially uninitialized
    const status0 = await fetch(`${srv.baseUrl}/api/auth/status`).then(r => r.json() as Promise<Record<string, unknown>>);
    assert.equal(status0.initialized, false);
    assert.equal(status0.authenticated, false);

    // 2. First account registration over plain HTTP (no Secure flag, no sample transactions)
    const regRes1 = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@kakei.local',
        accountName: 'Owner',
        password: 'strongpassword123'
      })
    });
    assert.equal(regRes1.status, 201);
    const setCookiePlain = regRes1.headers.get('set-cookie');
    assert.ok(setCookiePlain && !setCookiePlain.includes('Secure'), 'Plain HTTP should not mark cookie Secure');
    const cookie1 = extractCookie(setCookiePlain);

    // Duplicate email must be rejected with 409
    const dupReg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@kakei.local',
        accountName: 'Duplicate',
        password: 'password1234'
      })
    });
    assert.equal(dupReg.status, 409);

    // 2b. Second independent account registration must succeed with isolated empty transactions
    const regRes2 = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'partner@kakei.local',
        accountName: 'Partner',
        password: 'partnerpassword123'
      })
    });
    assert.equal(regRes2.status, 201);
    const partnerCookie = extractCookie(regRes2.headers.get('set-cookie'));

    // 3. Login behind Tailscale Serve (X-Forwarded-Proto: https -> Secure flag must be set)
    const badLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@kakei.local', password: 'wrong' })
    });
    assert.equal(badLogin.status, 401);

    const loginHttps = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'
      },
      body: JSON.stringify({ email: 'owner@kakei.local', password: 'strongpassword123' })
    });
    assert.equal(loginHttps.status, 200);
    const setCookieHttps = loginHttps.headers.get('set-cookie');
    assert.ok(setCookieHttps && setCookieHttps.includes('Secure'), 'HTTPS proxy request must mark cookie Secure');
    const cookie2 = extractCookie(setCookieHttps);

    // 4. Multi-device session listing
    const sessRes = await fetch(`${srv.baseUrl}/api/auth/sessions`, { headers: { Cookie: cookie1 } }).then(
      r => r.json() as Promise<{ sessions: Array<{ id: string; deviceLabel: string; isCurrent: boolean }> }>
    );
    assert.equal(sessRes.sessions.length, 2);
    const iphoneSession = sessRes.sessions.find(s => s.deviceLabel.includes('iPhone'));
    assert.ok(iphoneSession && !iphoneSession.isCurrent);

    // 5. Bootstrap (no sample transactions) & CRUD + cross-session sync & multi-account isolation
    const boot1 = await fetch(`${srv.baseUrl}/api/bootstrap`, { headers: { Cookie: cookie1 } }).then(
      r =>
        r.json() as Promise<{
          transactions: Array<{ id: string; memo: string }>;
          recurringTemplates: Array<{ id: string; amount: number; dayOfMonth: number; memo: string; categoryId: string; type: string; paymentMethod: string }>;
          settings: { geminiConfigured: boolean };
        }>
    );
    assert.equal(boot1.transactions.length, 0);
    assert.ok(boot1.recurringTemplates.length >= 1);
    assert.equal(boot1.settings.geminiConfigured, false);

    // Update recurring template (amount & dayOfMonth)
    const targetRec = boot1.recurringTemplates[0];
    const recPutRes = await fetch(`${srv.baseUrl}/api/recurring/${encodeURIComponent(targetRec.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({
        type: targetRec.type,
        categoryId: targetRec.categoryId,
        amount: 65000,
        paymentMethod: targetRec.paymentMethod,
        memo: `${targetRec.memo}更新`,
        dayOfMonth: 28
      })
    });
    assert.equal(recPutRes.status, 200);
    const recPutJson = (await recPutRes.json()) as { recurringTemplate: { amount: number; dayOfMonth: number; memo: string } };
    assert.equal(recPutJson.recurringTemplate.amount, 65000);
    assert.equal(recPutJson.recurringTemplate.dayOfMonth, 28);

    const createTx = await fetch(`${srv.baseUrl}/api/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({
        date: '2026-12-13',
        type: 'expense',
        categoryId: 'food',
        amount: 980,
        paymentMethod: 'paypay',
        memo: '同期テスト購入'
      })
    });
    assert.equal(createTx.status, 201);

    // Verify cookie2 (device 2) immediately sees the new transaction, while partner account remains isolated
    const boot2 = await fetch(`${srv.baseUrl}/api/bootstrap`, { headers: { Cookie: cookie2 } }).then(
      r => r.json() as Promise<{ transactions: Array<{ id: string; memo: string }> }>
    );
    assert.ok(boot2.transactions.some(t => t.memo === '同期テスト購入'));

    const partnerBoot = await fetch(`${srv.baseUrl}/api/bootstrap`, { headers: { Cookie: partnerCookie } }).then(
      r => r.json() as Promise<{ transactions: Array<{ id: string; memo: string }> }>
    );
    assert.equal(partnerBoot.transactions.length, 0);

    // 6. Generic CSV Preview + Shifted Billing Date Commit + Duplicate skip
    const csvB64 = buildShiftJisRakutenCsvBytes().toString('base64');
    const previewRes = await fetch(`${srv.baseUrl}/api/import/csv/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ filename: 'statement.csv', contentBase64: csvB64 })
    }).then(r => r.json() as Promise<{ items: Array<{ date: string; originalDate: string; importHash: string; memo: string }> }>);
    assert.equal(previewRes.items.length, 4);

    // Shift item billing dates to next month while keeping importHash tied to originalDate
    const shiftedItems = previewRes.items.map((item, idx) => ({
      ...item,
      date: idx === 0 ? '2027-01-27' : '2027-01-15',
      memo: `${item.memo} (利用日: 12/10)`
    }));

    const commit1 = await fetch(`${srv.baseUrl}/api/import/csv/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ items: shiftedItems })
    }).then(r => r.json() as Promise<{ insertedCount: number; skippedCount: number; transactions: Array<{ date: string; source: string }> }>);
    assert.equal(commit1.insertedCount, 4);
    assert.equal(commit1.skippedCount, 0);
    assert.equal(commit1.transactions[0].date, '2027-01-27');
    assert.equal(commit1.transactions[0].source, 'csv_import');

    // Re-previewing and re-committing the unmodified CSV must still detect all 4 as duplicates
    const previewAgain = await fetch(`${srv.baseUrl}/api/import/csv/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ filename: 'statement.csv', contentBase64: csvB64 })
    }).then(r => r.json() as Promise<{ duplicateCount: number; items: Array<{ isDuplicate: boolean; importHash: string }> }>);
    assert.equal(previewAgain.duplicateCount, 4);

    const commit2 = await fetch(`${srv.baseUrl}/api/import/csv/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ items: previewRes.items })
    }).then(r => r.json() as Promise<{ insertedCount: number; skippedCount: number }>);
    assert.equal(commit2.insertedCount, 0);
    assert.equal(commit2.skippedCount, 4);

    // 7. Gemini receipt scan: unconfigured -> configure -> mock fetch -> valid extraction
    const unconfScan = await fetch(`${srv.baseUrl}/api/receipts/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: Buffer.from('fakejpg').toString('base64') })
    });
    assert.equal(unconfScan.status, 400);
    const unconfJson = (await unconfScan.json()) as { code?: string };
    assert.equal(unconfJson.code, 'GEMINI_NOT_CONFIGURED');

    const saveGemini = await fetch(`${srv.baseUrl}/api/settings/gemini`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ apiKey: 'AIzaTestKey123456', model: 'gemini-3.8-flash' })
    }).then(r => r.json() as Promise<{ settings: { geminiConfigured: boolean; geminiSource: string } }>);
    assert.equal(saveGemini.settings.geminiConfigured, true);
    assert.equal(saveGemini.settings.geminiSource, 'db');

    // Mock global fetch only for Google Gemini endpoint
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = typeof url === 'string' ? url : url.toString();
      if (urlStr.startsWith('https://generativelanguage.googleapis.com/')) {
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('x-goog-api-key'), 'AIzaTestKey123456');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        date: '2026-12-13',
                        storeName: 'ライフ 港北店',
                        totalAmount: 2450,
                        categoryId: 'food',
                        paymentMethod: 'paypay',
                        items: [{ name: '牛乳', price: 228 }],
                        notes: ''
                      })
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return realFetch(url, init);
    }) as typeof fetch;

    try {
      const scanRes = await fetch(`${srv.baseUrl}/api/receipts/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
        body: JSON.stringify({ mimeType: 'image/jpeg', imageBase64: Buffer.from('fakejpg').toString('base64') })
      });
      assert.equal(scanRes.status, 200);
      const scanJson = (await scanRes.json()) as { receipt: { storeName: string; totalAmount: number; categoryId: string } };
      assert.equal(scanJson.receipt.storeName, 'ライフ 港北店');
      assert.equal(scanJson.receipt.totalAmount, 2450);
      assert.equal(scanJson.receipt.categoryId, 'food');
    } finally {
      globalThis.fetch = realFetch;
    }

    // 8. Revoke device 2 session -> device 2 unauthorized afterwards
    const revokeRes = await fetch(`${srv.baseUrl}/api/auth/sessions/${iphoneSession!.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie1 }
    });
    assert.equal(revokeRes.status, 200);

    const revokedBoot = await fetch(`${srv.baseUrl}/api/bootstrap`, { headers: { Cookie: cookie2 } });
    assert.equal(revokedBoot.status, 401);
  } finally {
    await srv.close();
  }
});

test('Session idle timeout defaults to 30m/1m warning, keepalive extends, and inactivity expires session', async () => {
  const prevMs = process.env.SESSION_IDLE_TIMEOUT_MS;
  const prevWarn = process.env.SESSION_IDLE_WARNING_MS;
  const prevMins = process.env.SESSION_IDLE_MINUTES;

  delete process.env.SESSION_IDLE_TIMEOUT_MS;
  delete process.env.SESSION_IDLE_WARNING_MS;
  delete process.env.SESSION_IDLE_MINUTES;
  assert.deepEqual(getSessionIdleConfig(), {
    idleTimeoutMs: 30 * 60 * 1000,
    idleWarningMs: 60 * 1000
  });

  process.env.SESSION_IDLE_TIMEOUT_MS = '2500';
  process.env.SESSION_IDLE_WARNING_MS = '1000';
  const srv = await startTestServer();
  try {
    const status0 = (await fetch(`${srv.baseUrl}/api/auth/status`).then(r => r.json())) as {
      sessionConfig?: { idleTimeoutMs: number; idleWarningMs: number };
    };
    assert.deepEqual(status0.sessionConfig, { idleTimeoutMs: 2500, idleWarningMs: 1000 });

    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'idle@kakei.local',
        accountName: 'IdleUser',
        password: 'idlepassword123'
      })
    });
    assert.equal(reg.status, 201);
    const cookie = extractCookie(reg.headers.get('set-cookie'));

    await new Promise(res => setTimeout(res, 1500));
    const keepRes = await fetch(`${srv.baseUrl}/api/auth/keepalive`, {
      method: 'POST',
      headers: { Cookie: cookie }
    });
    assert.equal(keepRes.status, 200);
    const keepJson = (await keepRes.json()) as {
      ok: boolean;
      sessionConfig: { idleTimeoutMs: number; idleWarningMs: number };
    };
    assert.equal(keepJson.ok, true);
    assert.deepEqual(keepJson.sessionConfig, { idleTimeoutMs: 2500, idleWarningMs: 1000 });

    // Wait 1500ms (total 3000ms > 2500ms since register, but < 2500ms since keepalive)
    await new Promise(res => setTimeout(res, 1500));
    const bootOk = await fetch(`${srv.baseUrl}/api/bootstrap`, { headers: { Cookie: cookie } });
    assert.equal(bootOk.status, 200);
    const bootJson = (await bootOk.json()) as {
      sessionConfig?: { idleTimeoutMs: number; idleWarningMs: number };
    };
    assert.deepEqual(bootJson.sessionConfig, { idleTimeoutMs: 2500, idleWarningMs: 1000 });

    // Wait > 2500ms with zero requests so server idle timer expires
    await new Promise(res => setTimeout(res, 2700));
    const expiredBoot = await fetch(`${srv.baseUrl}/api/bootstrap`, { headers: { Cookie: cookie } });
    assert.equal(expiredBoot.status, 401);
    const expiredJson = (await expiredBoot.json()) as { code?: string };
    assert.equal(expiredJson.code, 'SESSION_EXPIRED');

    const statusAfter = (await fetch(`${srv.baseUrl}/api/auth/status`, {
      headers: { Cookie: cookie }
    }).then(r => r.json())) as { authenticated: boolean };
    assert.equal(statusAfter.authenticated, false);
  } finally {
    await srv.close();
    if (prevMs === undefined) delete process.env.SESSION_IDLE_TIMEOUT_MS;
    else process.env.SESSION_IDLE_TIMEOUT_MS = prevMs;
    if (prevWarn === undefined) delete process.env.SESSION_IDLE_WARNING_MS;
    else process.env.SESSION_IDLE_WARNING_MS = prevWarn;
    if (prevMins === undefined) delete process.env.SESSION_IDLE_MINUTES;
    else process.env.SESSION_IDLE_MINUTES = prevMins;
  }
});

test('parsePastedAmount handles yen symbols, commas, full-width digits, decimals, and rejects non-numeric text', () => {
  assert.equal(parsePastedAmount('1580'), '1580');
  assert.equal(parsePastedAmount('1,580'), '1580');
  assert.equal(parsePastedAmount('¥1,580'), '1580');
  assert.equal(parsePastedAmount('￥１，５８０円'), '1580');
  assert.equal(parsePastedAmount('-3,480'), '3480');
  assert.equal(parsePastedAmount('1,280.00'), '1280');
  assert.equal(parsePastedAmount('2026/12/15 合計 ¥2,450 (税込)'), '2450');
  assert.equal(parsePastedAmount('合計 3,200円'), '3200');
  assert.equal(parsePastedAmount('1234567890'), '12345678');
  assert.equal(parsePastedAmount('abc'), null);
  assert.equal(parsePastedAmount('   '), null);
});
