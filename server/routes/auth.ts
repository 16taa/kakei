import express from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import {
  clearSessionCookie,
  createSession,
  getSessionIdleConfig,
  hashPassword,
  parseCookies,
  requireAuth,
  resolveSession,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyPassword
} from '../auth.js';
import { getJstNowIso, seedDefaultUserData } from '../db.js';

const registerSchema = z
  .object({
    email: z.string().trim().email('有効なメールアドレスを入力してください').max(120),
    accountName: z.string().trim().min(1, 'アカウント名を入力してください').max(60).optional(),
    displayName: z.string().trim().min(1, 'アカウント名を入力してください').max(60).optional(),
    password: z.string().min(8, 'パスワードは8文字以上にしてください').max(128)
  })
  .refine(d => Boolean(d.accountName || d.displayName), {
    message: 'アカウント名を入力してください'
  });

const loginSchema = z.object({
  email: z.string().trim().email('有効なメールアドレスを入力してください'),
  password: z.string().min(1, 'パスワードを入力してください')
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, '現在のパスワードを入力してください'),
  newPassword: z.string().min(8, '新しいパスワードは8文字以上にしてください').max(128)
});

export function createAuthRouter(db: DatabaseSync) {
  const router = express.Router();
  const authGuard = requireAuth(db);

  router.get('/status', (req, res) => {
    const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM users`).get() as { cnt?: unknown };
    const initialized = Number(countRow?.cnt || 0) > 0;
    const auth = resolveSession(db, req);
    const sessionConfig = getSessionIdleConfig();

    if (!auth) {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        clearSessionCookie(res, req);
      }
      res.json({ initialized, authenticated: false, sessionConfig });
      return;
    }

    res.json({
      initialized,
      authenticated: true,
      user: {
        id: auth.userId,
        email: auth.email,
        displayName: auth.displayName
      },
      sessionConfig
    });
  });

  const handleRegister: express.RequestHandler = (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const accountName = (parsed.data.accountName || parsed.data.displayName || '').trim();

    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'このメールアドレスはすでに登録されています。' });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const nowIso = getJstNowIso();

    let userId = 0;
    db.exec('BEGIN');
    try {
      const result = db
        .prepare(`INSERT INTO users (email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)`)
        .run(email, accountName, passwordHash, nowIso);
      userId = Number(result.lastInsertRowid);
      seedDefaultUserData(db, userId, false);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const session = createSession(db, userId, req);
    setSessionCookie(res, req, session.token);

    res.status(201).json({
      user: {
        id: userId,
        email,
        displayName: accountName
      }
    });
  };

  router.post('/register', handleRegister);
  router.post('/setup', handleRegister);

  router.post('/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const row = db
      .prepare(`SELECT id, email, display_name, password_hash FROM users WHERE email = ?`)
      .get(email) as
      | { id?: unknown; email?: unknown; display_name?: unknown; password_hash?: unknown }
      | undefined;

    if (!row || !verifyPassword(parsed.data.password, String(row.password_hash || ''))) {
      res.status(401).json({ error: 'メールアドレスまたはパスワードが正しくありません。' });
      return;
    }

    const userId = Number(row.id);
    const session = createSession(db, userId, req);
    setSessionCookie(res, req, session.token);

    res.json({
      user: {
        id: userId,
        email: String(row.email),
        displayName: String(row.display_name)
      }
    });
  });

  router.post('/keepalive', (req, res) => {
    const auth = resolveSession(db, req, { forceTouch: true });
    if (!auth) {
      clearSessionCookie(res, req);
      res.status(401).json({
        error: 'セッションの有効期限が切れました。再度ログインしてください。',
        code: 'SESSION_EXPIRED'
      });
      return;
    }

    res.json({
      ok: true,
      lastSeenAt: new Date().toISOString(),
      sessionConfig: getSessionIdleConfig()
    });
  });

  router.post('/logout', (req, res) => {
    const auth = resolveSession(db, req);
    if (auth) {
      db.prepare(`DELETE FROM sessions WHERE id = ?`).run(auth.sessionId);
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  router.get('/sessions', authGuard, (req, res) => {
    const auth = req.auth!;
    const nowIso = new Date().toISOString();
    const { idleTimeoutMs } = getSessionIdleConfig();
    const idleCutoffIso = new Date(Date.now() - idleTimeoutMs).toISOString();
    db.prepare(`DELETE FROM sessions WHERE user_id = ? AND (expires_at <= ? OR last_seen_at <= ?)`).run(
      auth.userId,
      nowIso,
      idleCutoffIso
    );

    const rows = db
      .prepare(`
        SELECT id, device_label, ip_address, created_at, last_seen_at, expires_at
        FROM sessions
        WHERE user_id = ?
        ORDER BY last_seen_at DESC
      `)
      .all(auth.userId) as Array<Record<string, unknown>>;

    res.json({
      sessions: rows.map(r => ({
        id: String(r.id),
        deviceLabel: String(r.device_label),
        ipAddress: r.ip_address ? String(r.ip_address) : null,
        createdAt: String(r.created_at),
        lastSeenAt: String(r.last_seen_at),
        expiresAt: String(r.expires_at),
        isCurrent: String(r.id) === auth.sessionId
      }))
    });
  });

  router.delete('/sessions/:id', authGuard, (req, res) => {
    const auth = req.auth!;
    const targetId = String(req.params.id || '');
    const info = db
      .prepare(`DELETE FROM sessions WHERE id = ? AND user_id = ?`)
      .run(targetId, auth.userId);

    if (info.changes === 0) {
      res.status(404).json({ error: '対象のセッションが見つかりませんでした。' });
      return;
    }

    if (targetId === auth.sessionId) {
      clearSessionCookie(res, req);
    }
    res.json({ ok: true, revokedCurrent: targetId === auth.sessionId });
  });

  router.post('/change-password', authGuard, (req, res) => {
    const auth = req.auth!;
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || '入力内容を確認してください。' });
      return;
    }

    const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(auth.userId) as
      | { password_hash?: unknown }
      | undefined;

    if (!row || !verifyPassword(parsed.data.currentPassword, String(row.password_hash || ''))) {
      res.status(400).json({ error: '現在のパスワードが正しくありません。' });
      return;
    }

    const nextHash = hashPassword(parsed.data.newPassword);
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(nextHash, auth.userId);
    res.json({ ok: true });
  });

  return router;
}
