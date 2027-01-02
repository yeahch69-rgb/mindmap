import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import os from 'os';
import multer from 'multer';
import { fileURLToPath } from 'url';
import { initDatabase } from './db/database.js';
import {
  backupDatabaseToFirebase,
  exportCloudSnapshotToFile,
  exportDatabaseSnapshotToFile,
  getCloudSyncStatus,
  listCloudSnapshots,
  restoreDatabaseFromCloudSnapshot,
  restoreDatabaseFromFirebaseOnStartup,
  restoreDatabaseFromLocalFile,
  scheduleCloudBackup,
  startCloudSyncDaemon,
} from './db/cloudSync.js';
import { authenticateToken, requireAdmin } from './middleware/auth.js';
import { initWebPush, startPushScheduler } from './utils/webPush.js';
import { startNygcShiftSyncScheduler } from './services/nygcShiftSync.js';
import authRoutes, { ensureAdminAccount } from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import journalRoutes from './routes/journal.js';
import pushRoutes from './routes/push.js';
import spacesRoutes from './routes/spaces.js';
import sharedAttachmentsRoutes from './routes/sharedAttachments.js';
import translateRoutes from './routes/translate.js';
import {
  streamFromStorageWithLocalCache,
  syncLocalUploadsToFirebaseStorage,
} from './services/firebaseStorage.js';
import { cleanupOrphanDraftAttachments } from './services/sharedAttachments.js';

const app = express();
const PORT = Number(process.env.PORT) || 4100;
const HOST = process.env.HOST || '0.0.0.0';
const SERVER_STARTED_AT = new Date().toISOString();

process.on('unhandledRejection', (reason) => {
  console.error(`[Process] Unhandled promise rejection (${new Date().toISOString()}):`, reason);
});

process.on('uncaughtException', (err) => {
  console.error(`[Process] Uncaught exception (${new Date().toISOString()}):`, err);
  process.exit(1);
});

app.use(
  cors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true,
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));

// Trigger debounced Firebase DB snapshot after mutating API calls
app.use('/api', (req, res, next) => {
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    req.path !== '/push/test' &&
    !req.path.startsWith('/system/cloud-sync/') &&
    !req.path.startsWith('/translate')
  ) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        scheduleCloudBackup(`${req.method} ${req.path}`, 1200);
      }
    });
  }
  next();
});

const sqliteRestoreUpload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

app.get('/api/health', (_req, res) => {
  const cloudStatus = getCloudSyncStatus();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    uptimeSec: Math.floor(process.uptime()),
    startedAt: SERVER_STARTED_AT,
    restoreStatus: cloudStatus.restoreStatus,
  });
});

app.get('/api/system/cloud-sync', authenticateToken, requireAdmin, (_req, res) => {
  res.json({ status: getCloudSyncStatus() });
});

app.post('/api/system/cloud-sync/backup', authenticateToken, requireAdmin, async (_req, res) => {
  const ok = await backupDatabaseToFirebase('manual_user_trigger', true);
  res.json({ ok, status: getCloudSyncStatus() });
});

app.get('/api/system/cloud-sync/snapshots', authenticateToken, requireAdmin, async (_req, res) => {
  try {
    const snapshots = await listCloudSnapshots();
    res.json({ snapshots, status: getCloudSyncStatus() });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '스냅샷 목록을 불러오지 못했습니다.' });
  }
});

app.post(
  '/api/system/cloud-sync/restore-snapshot',
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    const generationId = String(req.body?.generationId || '').trim();
    if (!generationId) {
      res.status(400).json({ error: '복원할 스냅샷 ID(generationId)가 필요합니다.' });
      return;
    }

    try {
      const { entry, restored } = await restoreDatabaseFromCloudSnapshot(generationId, () => {
        initDatabase();
        ensureAdminAccount();
      });

      const cloudBackedUp = await backupDatabaseToFirebase(
        `manual_pitr_restore:${generationId}`,
        true
      );

      res.json({
        ok: true,
        entry,
        restored,
        cloudBackedUp,
        status: getCloudSyncStatus(),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || '시점 복원에 실패했습니다.' });
    }
  }
);

app.get(
  '/api/system/cloud-sync/snapshots/:generationId/download',
  authenticateToken,
  requireAdmin,
  async (req, res) => {
    const generationId = String(req.params.generationId || '').trim();
    if (!generationId) {
      res.status(400).json({ error: '다운로드할 스냅샷 ID가 필요합니다.' });
      return;
    }

    let filePath: string | null = null;
    try {
      const exported = await exportCloudSnapshotToFile(generationId);
      filePath = exported.filePath;
      res.setHeader('Content-Type', 'application/x-sqlite3');
      res.download(exported.filePath, exported.filename, () => {
        if (filePath && fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch {}
        }
      });
    } catch (err: any) {
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {}
      }
      res.status(400).json({ error: err?.message || '스냅샷 다운로드에 실패했습니다.' });
    }
  }
);

app.get('/api/system/cloud-sync/download', authenticateToken, requireAdmin, async (_req, res) => {
  let filePath: string | null = null;
  try {
    const exported = await exportDatabaseSnapshotToFile();
    filePath = exported.filePath;
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader('X-Backup-Users', String(exported.userCount));
    res.setHeader('X-Backup-Projects', String(exported.projectCount));
    res.setHeader('X-Backup-Events', String(exported.eventCount));
    res.download(exported.filePath, exported.filename, () => {
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {}
      }
    });
  } catch (err: any) {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {}
    }
    res.status(500).json({ error: err?.message || 'SQLite 백업 파일 생성에 실패했습니다.' });
  }
});

app.post(
  '/api/system/cloud-sync/restore',
  authenticateToken,
  requireAdmin,
  sqliteRestoreUpload.single('file'),
  async (req, res) => {
    const uploadedFile = req.file;
    if (!uploadedFile?.path) {
      res.status(400).json({ error: '복원할 SQLite(.db) 파일을 선택해주세요.' });
      return;
    }

    try {
      const restored = await restoreDatabaseFromLocalFile(uploadedFile.path, () => {
        initDatabase();
        ensureAdminAccount();
      });

      const cloudEnabled = getCloudSyncStatus().enabled;
      let cloudBackedUp = false;
      if (cloudEnabled) {
        cloudBackedUp = await backupDatabaseToFirebase('manual_sqlite_restore', true);
      }

      res.json({
        ok: true,
        restored,
        cloudBackedUp,
        status: getCloudSyncStatus(),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'SQLite DB 복원에 실패했습니다.' });
    } finally {
      try {
        if (fs.existsSync(uploadedFile.path)) fs.unlinkSync(uploadedFile.path);
      } catch {}
    }
  }
);

app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/journal', journalRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/spaces', spacesRoutes);
app.use('/api/shared-attachments', sharedAttachmentsRoutes);
app.use('/api/translate', translateRoutes);

// Uploaded attachments static serving with local disk cache + Firebase Storage auto-restore
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use('/uploads', async (req, res, next) => {
  const safeSubPath = req.path.replace(/^\/+/, '');
  if (!safeSubPath || safeSubPath.includes('..')) {
    res.status(400).send('Invalid file path');
    return;
  }
  const localFilePath = path.resolve(uploadsDir, safeSubPath);
  if (!localFilePath.startsWith(uploadsDir)) {
    res.status(403).send('Forbidden');
    return;
  }
  if (fs.existsSync(localFilePath) && fs.statSync(localFilePath).isFile()) {
    return express.static(uploadsDir, { maxAge: '365d', immutable: true })(req, res, next);
  }

  const streamed = await streamFromStorageWithLocalCache(safeSubPath, localFilePath, res, {
    cacheControl: 'public, max-age=31536000, immutable',
  });
  if (!streamed && !res.headersSent) {
    res.status(404).send('File not found');
  }
});

// Serve built client bundle in production when present
const clientDistPath = path.resolve(__dirname, '../../client/dist');

if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(`[Express] Unhandled error on ${req.method} ${req.originalUrl}:`, err);
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (req.path.startsWith('/api')) {
    res.status(status).json({ error: err?.message || 'Internal server error' });
    return;
  }
  res.status(status).send('Internal Server Error');
});

async function bootstrap() {
  const restoreStatus = await restoreDatabaseFromFirebaseOnStartup();
  if (restoreStatus === 'FAILED' && process.env.ALLOW_BOOT_WITHOUT_CLOUD_RESTORE !== 'true') {
    throw new Error(
      'Aborting server startup because Firebase DB restore failed after retries (set ALLOW_BOOT_WITHOUT_CLOUD_RESTORE=true only for emergency recovery).'
    );
  }
  initDatabase();
  ensureAdminAccount();
  initWebPush();
  startPushScheduler();
  startNygcShiftSyncScheduler();
  startCloudSyncDaemon();

  void cleanupOrphanDraftAttachments();
  void syncLocalUploadsToFirebaseStorage();
  setInterval(() => {
    void cleanupOrphanDraftAttachments();
  }, 6 * 60 * 60 * 1000);

  app.listen(PORT, HOST, () => {
    console.log(
      `Project Mindmap server listening on http://${HOST}:${PORT} (startedAt=${SERVER_STARTED_AT})`
    );
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
