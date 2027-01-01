import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import {
  checkpointAndCloseAuthDb,
  getActiveAuthDbPath,
  getAuthDatabase,
} from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import {
  bootDurableMirror,
  durableMirrorEnabled,
  flushDurableMirror,
} from './server/durableMirror.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  const db = getAuthDatabase();
  // Turso durable mirror: hydrate mirrored tables + question overrides
  // before serving. No-op (and no early question seeding) when
  // TURSO_DATABASE_URL is absent and DURABLE_MIRROR is not "on".
  await bootDurableMirror(db);
  app.use('/api', createApiRouter(db));

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distDir));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    console.warn(`[server] Production mode active but dist directory not found at ${distDir}`);
  }

  const PORT = Number(process.env.PORT) || 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `SMART M.1 EXAM MASTER server running on http://0.0.0.0:${PORT} (AUTH_DB_PATH=${getActiveAuthDbPath()})`
    );
  });

  const gracefulShutdown = () => {
    const finish = () => {
      checkpointAndCloseAuthDb();
      process.exit(0);
    };
    server.close(async () => {
      if (durableMirrorEnabled()) {
        // Best-effort flush of pending Turso snapshots (bounded).
        await Promise.race([
          flushDurableMirror(db).catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      finish();
    });
    setTimeout(finish, 3000).unref();
  };

  process.once('SIGINT', gracefulShutdown);
  process.once('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
