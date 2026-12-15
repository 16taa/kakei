import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';

export const SESSION_COOKIE_NAME = 'kakei_session';

export interface AuthContext {
  userId: number;
  sessionId: string;
  email: string;
  displayName: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function parseDeviceLabel(userAgent: string | undefined): string {
  const ua = userAgent || '';
  let os = 'ブラウザ';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Web';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/CriOS|Chrome/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua) && !/Chrome|CriOS/i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}

export function isHttpsRequest(req: Request): boolean {
  const proto = (req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return req.secure || proto === 'https';
}

export interface SessionIdleConfig {
  idleTimeoutMs: number;
  idleWarningMs: number;
}

export function getSessionIdleConfig(): SessionIdleConfig {
  const rawMs = Number(process.env.SESSION_IDLE_TIMEOUT_MS);
  const rawMins = Number(process.env.SESSION_IDLE_MINUTES);
  let idleTimeoutMs = 30 * 60 * 1000;
  if (Number.isFinite(rawMs) && rawMs >= 2000) {
    idleTimeoutMs = Math.floor(rawMs);
  } else if (Number.isFinite(rawMins) && rawMins >= 1 && rawMins <= 1440) {
    idleTimeoutMs = Math.round(rawMins * 60 * 1000);
  }

  const rawWarnMs = Number(process.env.SESSION_IDLE_WARNING_MS);
  let idleWarningMs = 60 * 1000;
  if (Number.isFinite(rawWarnMs) && rawWarnMs >= 1000) {
    idleWarningMs = Math.floor(rawWarnMs);
  }
  if (idleWarningMs >= idleTimeoutMs) {
    idleWarningMs = Math.min(idleWarningMs, Math.max(1000, Math.floor(idleTimeoutMs / 2)));
  }

  return { idleTimeoutMs, idleWarningMs };
}

export function getSessionTtlDays(): number {
  const raw = Number(process.env.SESSION_TTL_DAYS || '30');
  return Number.isFinite(raw) && raw >= 1 && raw <= 365 ? Math.floor(raw) : 30;
}

export function createSession(
  db: DatabaseSync,
  userId: number,
  req: Request
): { token: string; sessionId: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const sessionId = crypto.randomUUID();
  const ttlDays = getSessionTtlDays();
  const now = new Date();
  const expires = new Date(now.getTime() + ttlDays * 86400 * 1000);
  const deviceLabel = parseDeviceLabel(req.get('user-agent'));
  const ipAddress = req.ip || null;

  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, device_label, ip_address, created_at, last_seen_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, tokenHash, userId, deviceLabel, ipAddress, now.toISOString(), now.toISOString(), expires.toISOString());

  return { token, sessionId, expiresAt: expires.toISOString() };
}

export function setSessionCookie(res: Response, req: Request, token: string): void {
  const maxAge = getSessionTtlDays() * 86400;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, req: Request): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0'
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function resolveSession(
  db: DatabaseSync,
  req: Request,
  options?: { forceTouch?: boolean }
): AuthContext | null {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = hashToken(token);
  const nowIso = new Date().toISOString();

  const row = db.prepare(`
    SELECT s.id AS session_id, s.user_id, s.expires_at, s.last_seen_at, u.email, u.display_name
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as
    | {
        session_id?: unknown;
        user_id?: unknown;
        expires_at?: unknown;
        last_seen_at?: unknown;
        email?: unknown;
        display_name?: unknown;
      }
    | undefined;

  if (!row || !row.session_id) return null;

  const expiresAt = String(row.expires_at || '');
  if (!expiresAt || expiresAt <= nowIso) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(String(row.session_id));
    return null;
  }

  const { idleTimeoutMs } = getSessionIdleConfig();
  const lastSeenMs = Date.parse(String(row.last_seen_at || ''));
  if (Number.isFinite(lastSeenMs) && Date.now() - lastSeenMs >= idleTimeoutMs) {
    db.prepare(`DELETE FROM sessions WHERE id = ?`).run(String(row.session_id));
    return null;
  }

  const touchIntervalMs = Math.min(30_000, Math.max(1000, Math.floor(idleTimeoutMs / 4)));
  if (options?.forceTouch || !Number.isFinite(lastSeenMs) || Date.now() - lastSeenMs > touchIntervalMs) {
    db.prepare(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`).run(nowIso, String(row.session_id));
  }

  return {
    userId: Number(row.user_id),
    sessionId: String(row.session_id),
    email: String(row.email),
    displayName: String(row.display_name)
  };
}

export function requireAuth(db: DatabaseSync) {
  return (req: Request, res: Response, next: NextFunction) => {
    const auth = resolveSession(db, req);
    if (!auth) {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        clearSessionCookie(res, req);
      }
      res.status(401).json({
        error: 'セッションの有効期限が切れました。再度ログインしてください。',
        code: 'SESSION_EXPIRED'
      });
      return;
    }
    req.auth = auth;
    next();
  };
}
