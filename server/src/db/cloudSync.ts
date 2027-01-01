import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import { db, getDbPath, reloadDatabase } from './database.js';

interface ServiceAccountConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface BackupHistoryEntry {
  generationId: string;
  chunkCount: number;
  rawSizeBytes: number;
  compressedSizeBytes: number;
  userCount: number;
  projectCount: number;
  sha256: string;
  updatedAt: string;
  reason: string;
}

export type CloudRestoreStatus = 'NOT_RUN' | 'RESTORED' | 'NO_REMOTE_SNAPSHOT' | 'FAILED' | 'DISABLED' | 'NEEDS_SETUP';

export interface CloudSyncStatus {
  enabled: boolean;
  status: 'ACTIVE' | 'SYNCING' | 'NEEDS_SETUP' | 'DISABLED' | 'ERROR';
  restoreStatus: CloudRestoreStatus;
  projectId: string | null;
  lastSyncedAt: string | null;
  lastRestoredAt: string | null;
  lastReason: string | null;
  rawSizeBytes: number | null;
  compressedSizeBytes: number | null;
  snapshotGenerationCount: number;
  message: string;
}

const FIRESTORE_COLLECTION = 'mindmap_cloud_db';
const CHUNK_SIZE = 700_000; // Well under Firestore's 1 MiB document limit
const MAX_BACKUP_GENERATIONS = 5;
const RESTORE_RETRY_DELAYS_MS = [0, 1500, 3000, 5000];

let cachedServiceAccount: ServiceAccountConfig | null | undefined = undefined;
let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

const syncState: CloudSyncStatus = {
  enabled: false,
  status: 'NEEDS_SETUP',
  restoreStatus: 'NOT_RUN',
  projectId: null,
  lastSyncedAt: null,
  lastRestoredAt: null,
  lastReason: null,
  rawSizeBytes: null,
  compressedSizeBytes: null,
  snapshotGenerationCount: 0,
  message: 'Firebase 서비스 계정 설정 대기 중',
};

let lastUploadedSha256: string | null = null;
let isSyncInProgress = false;
let pendingBackupReason: string | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let shutdownHooksRegistered = false;

function normalizePrivateKey(raw: string): string {
  return raw.replace(/\\n/g, '\n').trim();
}

function loadServiceAccountConfig(): ServiceAccountConfig | null {
  if (cachedServiceAccount !== undefined) return cachedServiceAccount;

  if (process.env.DISABLE_CLOUD_SYNC === 'true') {
    syncState.enabled = false;
    syncState.status = 'DISABLED';
    syncState.message = 'DISABLE_CLOUD_SYNC 환경변수로 비활성화되어 있습니다.';
    cachedServiceAccount = null;
    return null;
  }

  let parsedJson: any = null;
  const rawJsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  const base64Env = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
  const filePathEnv = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();

  try {
    if (rawJsonEnv) {
      parsedJson = JSON.parse(rawJsonEnv);
    } else if (base64Env) {
      parsedJson = JSON.parse(Buffer.from(base64Env, 'base64').toString('utf8'));
    } else if (filePathEnv && fs.existsSync(filePathEnv)) {
      parsedJson = JSON.parse(fs.readFileSync(filePathEnv, 'utf8'));
    }
  } catch (err: any) {
    console.warn('[CloudSync] Failed to parse Firebase service account JSON:', err?.message || err);
  }

  const projectId = String(
    parsedJson?.project_id || process.env.FIREBASE_PROJECT_ID || ''
  ).trim();
  const clientEmail = String(
    parsedJson?.client_email || process.env.FIREBASE_CLIENT_EMAIL || ''
  ).trim();
  const privateKey = normalizePrivateKey(
    String(parsedJson?.private_key || process.env.FIREBASE_PRIVATE_KEY || '')
  );

  if (!projectId || !clientEmail || !privateKey) {
    syncState.enabled = false;
    syncState.status = 'NEEDS_SETUP';
    syncState.projectId = projectId || null;
    syncState.message =
      'FIREBASE_SERVICE_ACCOUNT_JSON 환경변수가 설정되지 않았습니다 (로컬 SQLite 단독 실행 중).';
    cachedServiceAccount = null;
    return null;
  }

  cachedServiceAccount = { projectId, clientEmail, privateKey };
  syncState.enabled = true;
  syncState.projectId = projectId;
  return cachedServiceAccount;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function getGoogleAccessToken(sa: ServiceAccountConfig): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAtMs - 60_000) {
    return cachedAccessToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.clientEmail,
      scope:
        'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  const signature = base64UrlEncode(signer.sign(sa.privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${errText}`);
  }

  const tokenData = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: tokenData.access_token,
    expiresAtMs: Date.now() + (tokenData.expires_in || 3600) * 1000,
  };
  return tokenData.access_token;
}

export function getFirebaseServiceAccountConfig(): ServiceAccountConfig | null {
  const fromCloudSync = loadServiceAccountConfig();
  if (fromCloudSync) return fromCloudSync;

  // Allow FCM to use Firebase credentials even if DISABLE_CLOUD_SYNC=true
  let parsedJson: any = null;
  const rawJsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  const base64Env = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?.trim();
  const filePathEnv = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  try {
    if (rawJsonEnv) {
      parsedJson = JSON.parse(rawJsonEnv);
    } else if (base64Env) {
      parsedJson = JSON.parse(Buffer.from(base64Env, 'base64').toString('utf8'));
    } else if (filePathEnv && fs.existsSync(filePathEnv)) {
      parsedJson = JSON.parse(fs.readFileSync(filePathEnv, 'utf8'));
    }
  } catch {
    return null;
  }

  const projectId = String(parsedJson?.project_id || process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = String(parsedJson?.client_email || process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(
    String(parsedJson?.private_key || process.env.FIREBASE_PRIVATE_KEY || '')
  );
  if (!projectId || !clientEmail || !privateKey) return null;
  return { projectId, clientEmail, privateKey };
}

export async function getFirebaseOAuthAccessToken(): Promise<{ projectId: string; accessToken: string } | null> {
  const sa = getFirebaseServiceAccountConfig();
  if (!sa) return null;
  const accessToken = await getGoogleAccessToken(sa);
  return { projectId: sa.projectId, accessToken };
}

function getFirestoreDocUrl(projectId: string, docId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${FIRESTORE_COLLECTION}/${encodeURIComponent(docId)}`;
}

async function firestoreGetDoc(sa: ServiceAccountConfig, docId: string, token: string) {
  const res = await fetch(getFirestoreDocUrl(sa.projectId, docId), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Firestore GET ${docId} failed (${res.status}): ${txt}`);
  }
  return (await res.json()) as any;
}

async function firestoreUpsertDoc(
  sa: ServiceAccountConfig,
  docId: string,
  fields: Record<string, any>,
  token: string
) {
  const res = await fetch(getFirestoreDocUrl(sa.projectId, docId), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Firestore PATCH ${docId} failed (${res.status}): ${txt}`);
  }
}

async function firestoreDeleteDoc(sa: ServiceAccountConfig, docId: string, token: string): Promise<void> {
  const res = await fetch(getFirestoreDocUrl(sa.projectId, docId), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok && res.status !== 404) {
    const txt = await res.text();
    throw new Error(`Firestore DELETE ${docId} failed (${res.status}): ${txt}`);
  }
}

function getChunkDocId(generationId: string | null | undefined, index: number): string {
  const gen = String(generationId || '').trim();
  return gen ? `snap_${gen}_chunk_${index}` : `chunk_${index}`;
}

function parseBackupHistory(fields: any): BackupHistoryEntry[] {
  const raw = fields?.historyJson?.stringValue;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry: any) =>
        entry &&
        typeof entry.generationId === 'string' &&
        entry.generationId.length > 0 &&
        Number.isFinite(Number(entry.chunkCount)) &&
        Number(entry.chunkCount) > 0
    );
  } catch {
    return [];
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function verifySqliteFile(filePath: string): {
  valid: boolean;
  userCount: number;
  projectCount: number;
  error?: string;
} {
  try {
    if (!fs.existsSync(filePath)) {
      return { valid: false, userCount: 0, projectCount: 0, error: 'File does not exist' };
    }
    const stat = fs.statSync(filePath);
    if (stat.size < 4096) {
      return { valid: false, userCount: 0, projectCount: 0, error: 'SQLite file too small' };
    }

    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, headerBuf, 0, 16, 0);
    fs.closeSync(fd);

    if (headerBuf.toString('utf8', 0, 15) !== 'SQLite format 3') {
      return { valid: false, userCount: 0, projectCount: 0, error: 'Invalid SQLite header' };
    }

    const testDb = new Database(filePath, { readonly: true });
    try {
      const integrity = testDb.pragma('integrity_check') as any[];
      if (!integrity || integrity[0]?.integrity_check !== 'ok') {
        testDb.close();
        return { valid: false, userCount: 0, projectCount: 0, error: 'integrity_check failed' };
      }

      const uRow = testDb.prepare('SELECT COUNT(*) as count FROM users').get() as {
        count: number;
      };
      const pRow = testDb.prepare('SELECT COUNT(*) as count FROM journal_projects').get() as {
        count: number;
      };
      testDb.close();
      return {
        valid: true,
        userCount: Number(uRow?.count || 0),
        projectCount: Number(pRow?.count || 0),
      };
    } catch (innerErr: any) {
      try {
        testDb.close();
      } catch {}
      return { valid: false, userCount: 0, projectCount: 0, error: innerErr.message };
    }
  } catch (err: any) {
    return { valid: false, userCount: 0, projectCount: 0, error: err.message };
  }
}

export function getCloudSyncStatus(): CloudSyncStatus {
  loadServiceAccountConfig();
  return { ...syncState };
}

export function getCloudRestoreStatus(): CloudRestoreStatus {
  return syncState.restoreStatus;
}

async function tryRestoreGeneration(
  sa: ServiceAccountConfig,
  token: string,
  meta: {
    generationId: string | null;
    chunkCount: number;
    sha256: string;
    updatedAt: string;
  }
): Promise<{
  rawBuffer: Buffer;
  gzBuffer: Buffer;
  verification: { valid: true; userCount: number; projectCount: number };
}> {
  const chunks = await Promise.all(
    Array.from({ length: meta.chunkCount }, async (_, i) => {
      const docId = getChunkDocId(meta.generationId, i);
      const cDoc = await firestoreGetDoc(sa, docId, token);
      const dataStr = cDoc?.fields?.data?.stringValue;
      if (typeof dataStr !== 'string') {
        throw new Error(`Missing data in Firestore ${docId}`);
      }
      return dataStr;
    })
  );

  const gzBuffer = Buffer.from(chunks.join(''), 'base64');
  const rawBuffer = zlib.gunzipSync(gzBuffer);

  if (meta.sha256) {
    const actualSha = crypto.createHash('sha256').update(rawBuffer).digest('hex');
    if (actualSha !== meta.sha256) {
      throw new Error(`Snapshot SHA-256 mismatch (expected ${meta.sha256}, got ${actualSha})`);
    }
  }

  const tempRestorePath = path.resolve(
    os.tmpdir(),
    `mindmap_cloud_restore_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );

  try {
    fs.writeFileSync(tempRestorePath, rawBuffer);
    const verification = verifySqliteFile(tempRestorePath);
    if (!verification.valid) {
      throw new Error(`Restored DB failed verification: ${verification.error}`);
    }
    reloadDatabase(tempRestorePath);
    return {
      rawBuffer,
      gzBuffer,
      verification: {
        valid: true,
        userCount: verification.userCount,
        projectCount: verification.projectCount,
      },
    };
  } finally {
    try {
      if (fs.existsSync(tempRestorePath)) fs.unlinkSync(tempRestorePath);
    } catch {}
  }
}

export async function restoreDatabaseFromFirebaseOnStartup(): Promise<CloudRestoreStatus> {
  if (process.env.DISABLE_CLOUD_SYNC === 'true') {
    syncState.restoreStatus = 'DISABLED';
    return 'DISABLED';
  }
  const sa = loadServiceAccountConfig();
  if (!sa) {
    syncState.restoreStatus = 'NEEDS_SETUP';
    return 'NEEDS_SETUP';
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt < RESTORE_RETRY_DELAYS_MS.length; attempt++) {
    const delayMs = RESTORE_RETRY_DELAYS_MS[attempt];
    if (delayMs > 0) {
      await sleep(delayMs);
    }

    try {
      const token = await getGoogleAccessToken(sa);
      const manifestDoc = await firestoreGetDoc(sa, 'manifest', token);
      const fields = manifestDoc?.fields;
      if (!fields || !fields.chunkCount) {
        console.log(`☁️ [CloudSync] Connected to Firebase (${sa.projectId}). No remote snapshot yet.`);
        syncState.restoreStatus = 'NO_REMOTE_SNAPSHOT';
        syncState.status = 'ACTIVE';
        syncState.message = `Firebase Firestore(${sa.projectId}) 연결됨 (아직 원격 백업 없음)`;
        return 'NO_REMOTE_SNAPSHOT';
      }

      const history = parseBackupHistory(fields);
      syncState.snapshotGenerationCount = history.length || 1;

      const candidates: Array<{
        generationId: string | null;
        chunkCount: number;
        sha256: string;
        updatedAt: string;
      }> = [];

      const primaryChunkCount = parseInt(fields.chunkCount.integerValue || '0', 10);
      if (primaryChunkCount > 0) {
        candidates.push({
          generationId: fields.generationId?.stringValue || null,
          chunkCount: primaryChunkCount,
          sha256: fields.sha256?.stringValue || '',
          updatedAt: fields.updatedAt?.stringValue || new Date().toISOString(),
        });
      }

      // Fallback candidates from immutable rolling history (newest -> oldest)
      for (const entry of history) {
        if (candidates.some((c) => c.generationId && c.generationId === entry.generationId)) {
          continue;
        }
        candidates.push({
          generationId: entry.generationId,
          chunkCount: entry.chunkCount,
          sha256: entry.sha256 || '',
          updatedAt: entry.updatedAt || new Date().toISOString(),
        });
      }

      if (candidates.length === 0) {
        throw new Error('Remote manifest exists but contains no valid snapshot candidates');
      }

      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        try {
          const restored = await tryRestoreGeneration(sa, token, cand);
          lastUploadedSha256 =
            cand.sha256 || crypto.createHash('sha256').update(restored.rawBuffer).digest('hex');
          syncState.status = 'ACTIVE';
          syncState.restoreStatus = 'RESTORED';
          syncState.lastRestoredAt = cand.updatedAt;
          syncState.lastSyncedAt = cand.updatedAt;
          syncState.rawSizeBytes = restored.rawBuffer.length;
          syncState.compressedSizeBytes = restored.gzBuffer.length;
          const fallbackNote = i > 0 ? ` [이전 정상 스냅샷 ${cand.generationId}로 폴백]` : '';
          syncState.message = `Firebase Firestore(${sa.projectId})에서 DB 복원 완료 (사용자 ${restored.verification.userCount}명, 프로젝트 ${restored.verification.projectCount}개)${fallbackNote}`;

          console.log(
            `✅ [CloudSync] Restored SQLite DB from Firebase (${sa.projectId}, gen=${cand.generationId || 'legacy'}) - Users: ${restored.verification.userCount}, Projects: ${restored.verification.projectCount}${fallbackNote}`
          );
          return 'RESTORED';
        } catch (candErr: any) {
          lastError = candErr;
          console.warn(
            `[CloudSync] Candidate restore failed (attempt ${attempt + 1}, gen=${cand.generationId || 'legacy'}):`,
            candErr?.message || candErr
          );
        }
      }
    } catch (err: any) {
      lastError = err;
      console.warn(
        `[CloudSync] Startup restore error (attempt ${attempt + 1}/${RESTORE_RETRY_DELAYS_MS.length}):`,
        err?.message || err
      );
    }
  }

  const errMsg = (lastError as any)?.message || String(lastError || 'unknown error');
  syncState.status = 'ERROR';
  syncState.restoreStatus = 'FAILED';
  syncState.message = `복원 실패 (자동 백업 잠금됨): ${errMsg}`;
  console.error(
    `🚨 [CloudSync] CRITICAL: All ${RESTORE_RETRY_DELAYS_MS.length} startup restore attempts failed. Automatic backups are HARD-LOCKED to prevent overwriting remote data. Error: ${errMsg}`
  );
  return 'FAILED';
}

export async function backupDatabaseToFirebase(reason = 'manual', force = false): Promise<boolean> {
  const sa = loadServiceAccountConfig();
  if (!sa) return false;

  // HARD LOCK: never overwrite remote snapshots after a failed startup restore
  if (syncState.restoreStatus === 'FAILED') {
    console.error(
      `🚨 [CloudSync] Blocked backup (reason=${reason}) because startup restore FAILED. Refusing to overwrite Firestore.`
    );
    return false;
  }

  if (isSyncInProgress) {
    pendingBackupReason = reason;
    return false;
  }

  isSyncInProgress = true;
  const tempPath = path.resolve(
    os.tmpdir(),
    `mindmap_cloud_snap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );

  try {
    await db.backup(tempPath);

    const check = verifySqliteFile(tempPath);
    if (!check.valid) {
      throw new Error(`Local snapshot failed verification: ${check.error}`);
    }

    const rawBuffer = fs.readFileSync(tempPath);
    const rawSize = rawBuffer.length;
    const sha256 = crypto.createHash('sha256').update(rawBuffer).digest('hex');

    if (!force && lastUploadedSha256 === sha256 && syncState.status === 'ACTIVE') {
      return true;
    }

    const token = await getGoogleAccessToken(sa);

    // Fetch current remote manifest to protect against overwriting richer data & preserve rolling history
    const existingManifest = await firestoreGetDoc(sa, 'manifest', token);
    const existingFields = existingManifest?.fields;
    const remoteUsers = parseInt(existingFields?.userCount?.integerValue || '0', 10);
    const remoteProjects = parseInt(existingFields?.projectCount?.integerValue || '0', 10);
    const existingHistory = parseBackupHistory(existingFields);

    // Strong safety guards:
    // 1) If we did not cleanly restore an existing snapshot, never shrink/overwrite a richer remote snapshot.
    if (syncState.restoreStatus !== 'RESTORED' && (remoteUsers > 0 || remoteProjects > 0)) {
      console.warn(
        `🚨 [CloudSync] Blocking backup (reason=${reason}): remote snapshot exists (users=${remoteUsers}, projects=${remoteProjects}) while restoreStatus=${syncState.restoreStatus}.`
      );
      return false;
    }

    // 2) Even if restored or forced, refuse automatic overwrite of a populated remote DB with a blank/admin-only DB
    //    (protects against ensureAdminAccount() creating userCount=1 after any empty DB initialization).
    const looksBlankOrAdminOnly = check.userCount <= 1 && check.projectCount === 0;
    const remoteHasRealData = remoteUsers > 1 || remoteProjects > 0;
    if (!force && looksBlankOrAdminOnly && remoteHasRealData) {
      console.warn(
        `🚨 [CloudSync] Blocking backup (reason=${reason}): refusing to overwrite populated remote snapshot (users=${remoteUsers}, projects=${remoteProjects}) with near-empty local DB (users=${check.userCount}, projects=${check.projectCount}).`
      );
      return false;
    }

    syncState.status = 'SYNCING';

    const gzBuffer = zlib.gzipSync(rawBuffer, { level: 9 });
    const compressedSize = gzBuffer.length;
    const base64Str = gzBuffer.toString('base64');

    const chunks: string[] = [];
    for (let i = 0; i < base64Str.length; i += CHUNK_SIZE) {
      chunks.push(base64Str.slice(i, i + CHUNK_SIZE));
    }

    // Immutable generation ID: never overwrite in-place chunks of the currently live snapshot
    const generationId = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    for (let i = 0; i < chunks.length; i++) {
      await firestoreUpsertDoc(
        sa,
        getChunkDocId(generationId, i),
        {
          generationId: { stringValue: generationId },
          index: { integerValue: String(i) },
          data: { stringValue: chunks[i] },
        },
        token
      );
    }

    const nowIso = new Date().toISOString();
    const newEntry: BackupHistoryEntry = {
      generationId,
      chunkCount: chunks.length,
      rawSizeBytes: rawSize,
      compressedSizeBytes: compressedSize,
      userCount: check.userCount,
      projectCount: check.projectCount,
      sha256,
      updatedAt: nowIso,
      reason,
    };

    const nextHistory = [newEntry, ...existingHistory].slice(0, MAX_BACKUP_GENERATIONS);
    const evictedEntries = [newEntry, ...existingHistory].slice(MAX_BACKUP_GENERATIONS);

    // Commit manifest atomically AFTER all new generation chunks have succeeded
    await firestoreUpsertDoc(
      sa,
      'manifest',
      {
        generationId: { stringValue: generationId },
        chunkCount: { integerValue: String(chunks.length) },
        rawSizeBytes: { integerValue: String(rawSize) },
        compressedSizeBytes: { integerValue: String(compressedSize) },
        userCount: { integerValue: String(check.userCount) },
        projectCount: { integerValue: String(check.projectCount) },
        sha256: { stringValue: sha256 },
        updatedAt: { stringValue: nowIso },
        reason: { stringValue: reason },
        historyJson: { stringValue: JSON.stringify(nextHistory) },
      },
      token
    );

    // Best-effort cleanup of generations older than MAX_BACKUP_GENERATIONS
    for (const old of evictedEntries) {
      for (let i = 0; i < old.chunkCount; i++) {
        await firestoreDeleteDoc(sa, getChunkDocId(old.generationId, i), token).catch(() => {});
      }
    }

    lastUploadedSha256 = sha256;
    syncState.status = 'ACTIVE';
    syncState.restoreStatus = 'RESTORED';
    syncState.lastSyncedAt = nowIso;
    syncState.lastReason = reason;
    syncState.rawSizeBytes = rawSize;
    syncState.compressedSizeBytes = compressedSize;
    syncState.snapshotGenerationCount = nextHistory.length;
    syncState.message = `Firebase Firestore(${sa.projectId}) 자동 백업 가동 중 (${(
      compressedSize / 1024
    ).toFixed(1)} KB · 최근 ${nextHistory.length}세대 보관)`;

    console.log(
      `☁️ [CloudSync] Backed up SQLite DB to Firebase (gen=${generationId}, ${(rawSize / 1024).toFixed(1)}KB -> ${(
        compressedSize / 1024
      ).toFixed(1)}KB, reason: ${reason}, kept=${nextHistory.length})`
    );
    return true;
  } catch (err: any) {
    console.warn('[CloudSync] Backup error:', err?.message || err);
    syncState.status = 'ERROR';
    syncState.message = `백업 오류: ${err?.message || err}`;
    return false;
  } finally {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {}
    isSyncInProgress = false;

    if (pendingBackupReason) {
      const nextReason = pendingBackupReason;
      pendingBackupReason = null;
      scheduleCloudBackup(nextReason, 1000);
    }
  }
}

export function scheduleCloudBackup(reason = 'db_mutation', delayMs = 1200): void {
  const sa = loadServiceAccountConfig();
  if (!sa) return;
  if (syncState.restoreStatus === 'FAILED') return;

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void backupDatabaseToFirebase(reason, false);
  }, delayMs);
}

function ensureShutdownHooks(): void {
  if (shutdownHooksRegistered) return;
  shutdownHooksRegistered = true;

  const handleShutdown = async (signal: string) => {
    const sa = loadServiceAccountConfig();
    if (!sa) {
      process.exit(0);
      return;
    }
    if (syncState.restoreStatus !== 'RESTORED' && syncState.restoreStatus !== 'NO_REMOTE_SNAPSHOT') {
      console.warn(
        `☁️ [CloudSync] Skipping shutdown backup (restoreStatus=${syncState.restoreStatus}) to protect remote data.`
      );
      process.exit(0);
      return;
    }
    console.log(`☁️ [CloudSync] Received ${signal}, flushing final DB backup to Firebase...`);
    try {
      await backupDatabaseToFirebase(`shutdown_${signal}`, false);
    } catch {}
    process.exit(0);
  };

  process.once('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
}

export function startCloudSyncDaemon(): void {
  ensureShutdownHooks();
  const sa = loadServiceAccountConfig();
  if (!sa) return;
  if (syncState.restoreStatus === 'FAILED') {
    console.error('🚨 [CloudSync] Daemon startup backup skipped because restoreStatus=FAILED.');
    return;
  }

  setTimeout(() => {
    void backupDatabaseToFirebase('server_startup', false);
  }, 2000);
}

export function isCloudSyncDisabled(): boolean {
  return process.env.DISABLE_CLOUD_SYNC === 'true';
}

export async function getFirebaseAuthContext(): Promise<{ projectId: string; accessToken: string } | null> {
  const sa = loadServiceAccountConfig();
  if (!sa) return null;
  try {
    const accessToken = await getGoogleAccessToken(sa);
    return { projectId: sa.projectId, accessToken };
  } catch (err: any) {
    console.warn('[CloudSync] Failed to acquire Google OAuth access token:', err?.message || err);
    return null;
  }
}

export async function exportDatabaseSnapshotToFile(): Promise<{
  filePath: string;
  sizeBytes: number;
  userCount: number;
  projectCount: number;
  filename: string;
}> {
  const tempPath = path.resolve(
    os.tmpdir(),
    `mindmap_manual_export_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );
  await db.backup(tempPath);
  const check = verifySqliteFile(tempPath);
  if (!check.valid) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {}
    throw new Error(`Exported SQLite DB failed verification: ${check.error}`);
  }
  const sizeBytes = fs.statSync(tempPath).size;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13).replace('T', '-');
  return {
    filePath: tempPath,
    sizeBytes,
    userCount: check.userCount,
    projectCount: check.projectCount,
    filename: `mindsync-backup-${stamp}.db`,
  };
}

export async function restoreDatabaseFromLocalFile(
  uploadedPath: string,
  afterReload?: () => void
): Promise<{
  userCount: number;
  projectCount: number;
  sizeBytes: number;
}> {
  const check = verifySqliteFile(uploadedPath);
  if (!check.valid) {
    throw new Error(`올바른 MindSync SQLite DB 파일이 아닙니다: ${check.error || '검증 실패'}`);
  }
  const sizeBytes = fs.statSync(uploadedPath).size;

  const rollbackPath = path.resolve(
    os.tmpdir(),
    `mindmap_rollback_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );
  let hasRollback = false;
  try {
    await db.backup(rollbackPath);
    hasRollback = fs.existsSync(rollbackPath);
  } catch {
    hasRollback = false;
  }

  try {
    reloadDatabase(uploadedPath);
    if (afterReload) {
      afterReload();
    }
    lastUploadedSha256 = null;
    syncState.restoreStatus = 'RESTORED';
    syncState.status = 'ACTIVE';
    syncState.rawSizeBytes = sizeBytes;
    syncState.lastRestoredAt = new Date().toISOString();
    syncState.message = `로컬 SQLite 파일에서 DB 복원 완료 (사용자 ${check.userCount}명, 프로젝트 ${check.projectCount}개)`;
    return {
      userCount: check.userCount,
      projectCount: check.projectCount,
      sizeBytes,
    };
  } catch (err) {
    if (hasRollback) {
      try {
        reloadDatabase(rollbackPath);
      } catch (rbErr) {
        console.error('[CloudSync] Rollback after failed local restore also failed:', rbErr);
      }
    }
    throw err;
  } finally {
    try {
      if (fs.existsSync(rollbackPath)) fs.unlinkSync(rollbackPath);
    } catch {}
  }
}

export { getDbPath };
