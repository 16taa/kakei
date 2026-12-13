import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { openDatabase } from './db.js';
import { createAuthRouter } from './routes/auth.js';
import { createDataRouter } from './routes/data.js';
import { createImportExportRouter } from './routes/importExport.js';
import { createReceiptsRouter } from './routes/receipts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppInstance {
  app: express.Express;
  db: DatabaseSync;
}

function loadDotEnvIfPresent() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

export function createApp(options?: { dbPath?: string; clientDistDir?: string }): AppInstance {
  const db = openDatabase(options?.dbPath);
  const app = express();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createDataRouter(db));
  app.use('/api', createImportExportRouter(db));
  app.use('/api/receipts', createReceiptsRouter(db));

  // Unknown API routes always return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'APIエンドポイントが見つかりません。' });
  });

  const clientDistDir = options?.clientDistDir || path.resolve(__dirname, '../client');
  const indexHtml = path.join(clientDistDir, 'index.html');

  if (fs.existsSync(indexHtml)) {
    app.use(express.static(clientDistDir, { index: false }));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.sendFile(indexHtml);
        return;
      }
      next();
    });
  }

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[kakei-server-error]', err);
    res.status(500).json({ error: 'サーバー内部エラーが発生しました。' });
  });

  return { app, db };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  loadDotEnvIfPresent();
  const port = Number(process.env.PORT || '3000');
  const host = process.env.HOST || '0.0.0.0';
  const { app, db } = createApp();

  const server = app.listen(port, host, () => {
    console.log(`Kakei server listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
