import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import { db, getDbPath, reloadDatabase } from './database.js';
import { getJstDateStr } from '../utils/jstTime.js';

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
  eventCount: number;
  thoughtCount: number;
  spaceCount: number;
  sha256: string;
  updatedAt: string;
  dayKey: string; // YYYY-MM-DD (JST)
  reason: string;
}

export type CloudRestoreStatus =
  | 'NOT_RUN'
  | 'RESTORED'
  | 'NO_REMOTE_SNAPSHOT'
  | 'FAILED'
  | 'DISABLED'
  | 'NEEDS_SETUP';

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
  recentSnapshotCount: number;
  dailySnapshotCount: number;
  rtdbMirrorEnabled: boolean;
  rtdbMirrorStatus: 'ACTIVE' | 'UNCONFIGURED' | 'ERROR';
  rtdbMirrorMessage: string;
  message: string;
}

export interface SqliteVerificationResult {
  valid: boolean;
  userCount: number;
  projectCount: number;
  eventCount: number;
  thoughtCount: number;
  spaceCount: number;
  error?: string;
}

const FIRESTORE_COLLECTION = 'mindmap_cloud_db';
const RTDB_ROOT_PATH = 'mindmap_cloud_db';
const CHUNK_SIZE = 700_000; // Well under Firestore's 1 MiB document limit
const MAX_RECENT_GENERATIONS = 15;
const MAX_DAILY_GENERATIONS = 30;
const RESTORE_RETRY_DELAYS_MS = [0, 1500, 3000, 5000];
const OAUTH_FETCH_TIMEOUT_MS = 12_000;
const CLOUD_FETCH_TIMEOUT_MS = 15_000;
const SHUTDOWN_FLUSH_TIMEOUT_MS = 8_000;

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
  recentSnapshotCount: 0,
  dailySnapshotCount: 0,
  rtdbMirrorEnabled: false,
  rtdbMirrorStatus: 'UNCONFIGURED',
  rtdbMirrorMessage: 'FIREBASE_DATABASE_URL 미설정 (설정 시 Realtime Database 이중화 백업 활성화)',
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

function getRealtimeDatabaseUrl(): string | null {
  const raw = (
    process.env.FIREBASE_DATABASE_URL ||
    process.env.FIREBASE_RTDB_URL ||
    ''
  ).trim();
  if (!raw) return null;
  if (!/^https:\/\/[a-z0-9.-]+/i.test(raw)) return null;
  return raw.replace(/\/+$/, '');
}

function refreshRtdbMirrorConfigState(): string | null {
  const url = getRealtimeDatabaseUrl();
  if (!url) {
    syncState.rtdbMirrorEnabled = false;
    syncState.rtdbMirrorStatus = 'UNCONFIGURED';
    syncState.rtdbMirrorMessage =
      'FIREBASE_DATABASE_URL 미설정 (Render 환경변수에 Realtime Database URL 추가 시 이중화 자동 활성화)';
    return null;
  }
  syncState.rtdbMirrorEnabled = true;
  if (syncState.rtdbMirrorStatus === 'UNCONFIGURED') {
    syncState.rtdbMirrorStatus = 'ACTIVE';
    syncState.rtdbMirrorMessage = `Realtime Database 이중화 백업 연결됨 (${url})`;
  }
  return url;
}

function loadServiceAccountConfig(): ServiceAccountConfig | null {
  refreshRtdbMirrorConfigState();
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
      scope: [
        'https://www.googleapis.com/auth/cloud-platform',
        'https://www.googleapis.com/auth/datastore',
        'https://www.googleapis.com/auth/firebase.messaging',
        'https://www.googleapis.com/auth/firebase.database',
        'https://www.googleapis.com/auth/userinfo.email',
      ].join(' '),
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
    signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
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

// ---------------------------------------------------------------------------
// Firestore REST helpers
// ---------------------------------------------------------------------------
function getFirestoreDocUrl(projectId: string, docId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/${FIRESTORE_COLLECTION}/${encodeURIComponent(docId)}`;
}

async function firestoreGetDoc(sa: ServiceAccountConfig, docId: string, token: string) {
  const res = await fetch(getFirestoreDocUrl(sa.projectId, docId), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(CLOUD_FETCH_TIMEOUT_MS),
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
    signal: AbortSignal.timeout(CLOUD_FETCH_TIMEOUT_MS),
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
    signal: AbortSignal.timeout(CLOUD_FETCH_TIMEOUT_MS),
  });
  if (!res.ok && res.status !== 404) {
    const txt = await res.text();
    throw new Error(`Firestore DELETE ${docId} failed (${res.status}): ${txt}`);
  }
}

// ---------------------------------------------------------------------------
// Firebase Realtime Database REST helpers (Optional Dual-Cloud Mirror)
// ---------------------------------------------------------------------------
async function rtdbGetJson(rtdbUrl: string, subPath: string, token: string): Promise<any> {
  const res = await fetch(`${rtdbUrl}/${RTDB_ROOT_PATH}/${subPath}.json`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(CLOUD_FETCH_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`RTDB GET ${subPath} failed (${res.status}): ${txt}`);
  }
  return await res.json();
}

async function rtdbPutJson(rtdbUrl: string, subPath: string, payload: unknown, token: string): Promise<void> {
  const res = await fetch(`${rtdbUrl}/${RTDB_ROOT_PATH}/${subPath}.json`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(CLOUD_FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`RTDB PUT ${subPath} failed (${res.status}): ${txt}`);
  }
}

async function rtdbDeletePath(rtdbUrl: string, subPath: string, token: string): Promise<void> {
  const res = await fetch(`${rtdbUrl}/${RTDB_ROOT_PATH}/${subPath}.json`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(CLOUD_FETCH_TIMEOUT_MS),
  });
  if (!res.ok && res.status !== 404) {
    const txt = await res.text();
    throw new Error(`RTDB DELETE ${subPath} failed (${res.status}): ${txt}`);
  }
}

function getChunkDocId(generationId: string | null | undefined, index: number): string {
  const gen = String(generationId || '').trim();
  return gen ? `snap_${gen}_chunk_${index}` : `chunk_${index}`;
}

function normalizeHistoryEntries(rawList: unknown): BackupHistoryEntry[] {
  if (!Array.isArray(rawList)) return [];
  const out: BackupHistoryEntry[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as any;
    const generationId = String(e.generationId || '').trim();
    const chunkCount = Math.max(1, parseInt(String(e.chunkCount || '1'), 10) || 1);
    if (!generationId) continue;
    const updatedAt = String(e.updatedAt || '');
    const dayKey =
      typeof e.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.dayKey)
        ? e.dayKey
        : updatedAt
          ? getJstDateStr(new Date(updatedAt))
          : getJstDateStr(new Date());
    out.push({
      generationId,
      chunkCount,
      rawSizeBytes: Number(e.rawSizeBytes || 0),
      compressedSizeBytes: Number(e.compressedSizeBytes || 0),
      userCount: Number(e.userCount || 0),
      projectCount: Number(e.projectCount || 0),
      eventCount: Number(e.eventCount || 0),
      thoughtCount: Number(e.thoughtCount || 0),
      spaceCount: Number(e.spaceCount || 0),
      sha256: String(e.sha256 || ''),
      updatedAt,
      dayKey,
      reason: String(e.reason || ''),
    });
  }
  return out;
}

function parseFirestoreHistoryField(fields: any, fieldName: string): BackupHistoryEntry[] {
  const raw = fields?.[fieldName]?.stringValue;
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    return normalizeHistoryEntries(JSON.parse(raw));
  } catch {
    return [];
  }
}

function mergeDailyHistory(
  existingDaily: BackupHistoryEntry[],
  newEntry: BackupHistoryEntry
): { kept: BackupHistoryEntry[]; evicted: BackupHistoryEntry[] } {
  const byDay = new Map<string, BackupHistoryEntry>();
  for (const item of existingDaily) {
    if (!byDay.has(item.dayKey)) {
      byDay.set(item.dayKey, item);
    }
  }
  // Replace today's daily marker with the newest good snapshot of today
  const previousSameDay = byDay.get(newEntry.dayKey);
  byDay.set(newEntry.dayKey, newEntry);

  const sorted = Array.from(byDay.values()).sort((a, b) => b.dayKey.localeCompare(a.dayKey));
  const kept = sorted.slice(0, MAX_DAILY_GENERATIONS);
  const evicted = sorted.slice(MAX_DAILY_GENERATIONS);
  if (previousSameDay && previousSameDay.generationId !== newEntry.generationId) {
    evicted.push(previousSameDay);
  }
  return { kept, evicted };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeCountTable(conn: Database.Database, tableName: string): number {
  try {
    const row = conn.prepare(`SELECT COUNT(*) as count FROM ${tableName}`).get() as
      | { count?: number }
      | undefined;
    return Number(row?.count || 0);
  } catch {
    return 0;
  }
}

export function verifySqliteFile(filePath: string): SqliteVerificationResult {
  const emptyFail = (error: string): SqliteVerificationResult => ({
    valid: false,
    userCount: 0,
    projectCount: 0,
    eventCount: 0,
    thoughtCount: 0,
    spaceCount: 0,
    error,
  });

  try {
    if (!fs.existsSync(filePath)) return emptyFail('File does not exist');
    const stat = fs.statSync(filePath);
    if (stat.size < 4096) return emptyFail('SQLite file too small');

    const headerBuf = Buffer.alloc(16);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, headerBuf, 0, 16, 0);
    fs.closeSync(fd);

    if (headerBuf.toString('utf8', 0, 15) !== 'SQLite format 3') {
      return emptyFail('Invalid SQLite header');
    }

    const testDb = new Database(filePath, { readonly: true });
    try {
      const integrity = testDb.pragma('integrity_check') as any[];
      if (!integrity || integrity[0]?.integrity_check !== 'ok') {
        testDb.close();
        return emptyFail('integrity_check failed');
      }

      const uRow = testDb.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
      const pRow = testDb.prepare('SELECT COUNT(*) as count FROM journal_projects').get() as {
        count: number;
      };
      const eventCount = safeCountTable(testDb, 'calendar_events');
      const thoughtCount = safeCountTable(testDb, 'shared_thoughts');
      const spaceCount = safeCountTable(testDb, 'collab_spaces');

      testDb.close();
      return {
        valid: true,
        userCount: Number(uRow?.count || 0),
        projectCount: Number(pRow?.count || 0),
        eventCount,
        thoughtCount,
        spaceCount,
      };
    } catch (innerErr: any) {
      try {
        testDb.close();
      } catch {}
      return emptyFail(innerErr.message);
    }
  } catch (err: any) {
    return emptyFail(err.message);
  }
}

export function getCloudSyncStatus(): CloudSyncStatus {
  loadServiceAccountConfig();
  return { ...syncState };
}

export function getCloudRestoreStatus(): CloudRestoreStatus {
  return syncState.restoreStatus;
}

// ---------------------------------------------------------------------------
// Snapshot download & restore helpers (Firestore + RTDB fallback)
// ---------------------------------------------------------------------------
async function downloadFirestoreSnapshotBuffer(
  sa: ServiceAccountConfig,
  token: string,
  meta: { generationId: string | null; chunkCount: number; sha256: string }
): Promise<{ rawBuffer: Buffer; gzBuffer: Buffer }> {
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

  return { rawBuffer, gzBuffer };
}

async function downloadRtdbSnapshotBuffer(
  rtdbUrl: string,
  token: string,
  generationId: string,
  expectedSha256: string
): Promise<{ rawBuffer: Buffer; gzBuffer: Buffer }> {
  const snap = await rtdbGetJson(rtdbUrl, `snapshots/${encodeURIComponent(generationId)}`, token);
  const dataStr = snap?.dataBase64;
  if (typeof dataStr !== 'string' || !dataStr) {
    throw new Error(`Missing snapshot data in RTDB for gen=${generationId}`);
  }
  const gzBuffer = Buffer.from(dataStr, 'base64');
  const rawBuffer = zlib.gunzipSync(gzBuffer);
  const shaToCheck = expectedSha256 || String(snap?.sha256 || '');
  if (shaToCheck) {
    const actualSha = crypto.createHash('sha256').update(rawBuffer).digest('hex');
    if (actualSha !== shaToCheck) {
      throw new Error(`RTDB snapshot SHA-256 mismatch (expected ${shaToCheck}, got ${actualSha})`);
    }
  }
  return { rawBuffer, gzBuffer };
}

async function applyVerifiedBufferToDatabase(
  rawBuffer: Buffer,
  afterReload?: () => void
): Promise<SqliteVerificationResult> {
  const tempRestorePath = path.resolve(
    os.tmpdir(),
    `mindmap_cloud_restore_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );
  const rollbackPath = path.resolve(
    os.tmpdir(),
    `mindmap_cloud_rollback_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );

  let hasRollback = false;
  try {
    fs.writeFileSync(tempRestorePath, rawBuffer);
    const verification = verifySqliteFile(tempRestorePath);
    if (!verification.valid) {
      throw new Error(`Restored DB failed verification: ${verification.error}`);
    }

    if (afterReload) {
      try {
        await db.backup(rollbackPath);
        hasRollback = fs.existsSync(rollbackPath);
      } catch {
        hasRollback = false;
      }
    }

    try {
      reloadDatabase(tempRestorePath);
      if (afterReload) {
        afterReload();
      }
      return verification;
    } catch (reloadErr) {
      if (hasRollback) {
        try {
          reloadDatabase(rollbackPath);
        } catch (rbErr) {
          console.error('[CloudSync] Rollback after failed restore also failed:', rbErr);
        }
      }
      throw reloadErr;
    }
  } finally {
    try {
      if (fs.existsSync(tempRestorePath)) fs.unlinkSync(tempRestorePath);
    } catch {}
    try {
      if (fs.existsSync(rollbackPath)) fs.unlinkSync(rollbackPath);
    } catch {}
  }
}

async function tryRestoreFromRtdbOnStartup(
  sa: ServiceAccountConfig,
  rtdbUrl: string,
  token: string
): Promise<boolean> {
  const manifest = await rtdbGetJson(rtdbUrl, 'manifest', token);
  if (!manifest || !manifest.generationId) return false;

  const recent = normalizeHistoryEntries(manifest.recentHistory);
  const daily = normalizeHistoryEntries(manifest.dailyHistory);

  const candidates: Array<{ generationId: string; sha256: string; updatedAt: string }> = [
    {
      generationId: String(manifest.generationId),
      sha256: String(manifest.sha256 || ''),
      updatedAt: String(manifest.updatedAt || new Date().toISOString()),
    },
  ];

  for (const entry of [...recent, ...daily]) {
    if (!candidates.some((c) => c.generationId === entry.generationId)) {
      candidates.push({
        generationId: entry.generationId,
        sha256: entry.sha256,
        updatedAt: entry.updatedAt,
      });
    }
  }

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    try {
      const { rawBuffer, gzBuffer } = await downloadRtdbSnapshotBuffer(
        rtdbUrl,
        token,
        cand.generationId,
        cand.sha256
      );
      const verification = await applyVerifiedBufferToDatabase(rawBuffer);
      lastUploadedSha256 =
        cand.sha256 || crypto.createHash('sha256').update(rawBuffer).digest('hex');
      syncState.status = 'ACTIVE';
      syncState.restoreStatus = 'RESTORED';
      syncState.lastRestoredAt = cand.updatedAt;
      syncState.lastSyncedAt = cand.updatedAt;
      syncState.rawSizeBytes = rawBuffer.length;
      syncState.compressedSizeBytes = gzBuffer.length;
      syncState.recentSnapshotCount = recent.length;
      syncState.dailySnapshotCount = daily.length;
      syncState.snapshotGenerationCount = new Set([
        ...recent.map((r) => r.generationId),
        ...daily.map((d) => d.generationId),
      ]).size;
      syncState.rtdbMirrorStatus = 'ACTIVE';
      syncState.rtdbMirrorMessage = `Realtime Database에서 교차 복원 성공 (gen=${cand.generationId})`;
      syncState.message = `Realtime Database 이중화 백업에서 DB 복원 완료 (사용자 ${verification.userCount}명, 일정 ${verification.eventCount}개, 프로젝트 ${verification.projectCount}개)`;

      console.log(
        `✅ [CloudSync] Restored SQLite DB from Realtime Database fallback (gen=${cand.generationId}) - Users: ${verification.userCount}, Events: ${verification.eventCount}, Projects: ${verification.projectCount}`
      );
      return true;
    } catch (err: any) {
      console.warn(
        `[CloudSync] RTDB candidate restore failed (gen=${cand.generationId}):`,
        err?.message || err
      );
    }
  }
  return false;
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

  const rtdbUrl = refreshRtdbMirrorConfigState();
  let lastError: unknown = null;
  let firestoreHadManifest = false;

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
        // Before declaring NO_REMOTE_SNAPSHOT, check RTDB mirror if configured
        if (rtdbUrl) {
          try {
            const restoredFromRtdb = await tryRestoreFromRtdbOnStartup(sa, rtdbUrl, token);
            if (restoredFromRtdb) return 'RESTORED';
          } catch (rtdbErr: any) {
            console.warn('[CloudSync] RTDB fallback check error:', rtdbErr?.message || rtdbErr);
          }
        }
        console.log(`☁️ [CloudSync] Connected to Firebase (${sa.projectId}). No remote snapshot yet.`);
        syncState.restoreStatus = 'NO_REMOTE_SNAPSHOT';
        syncState.status = 'ACTIVE';
        syncState.message = `Firebase Firestore(${sa.projectId}) 연결됨 (아직 원격 백업 없음)`;
        return 'NO_REMOTE_SNAPSHOT';
      }

      firestoreHadManifest = true;
      const recentHistory = parseFirestoreHistoryField(fields, 'historyJson');
      const dailyHistory = parseFirestoreHistoryField(fields, 'dailyHistoryJson');
      syncState.recentSnapshotCount = recentHistory.length;
      syncState.dailySnapshotCount = dailyHistory.length;
      syncState.snapshotGenerationCount =
        new Set([
          ...recentHistory.map((r) => r.generationId),
          ...dailyHistory.map((d) => d.generationId),
        ]).size || 1;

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

      for (const entry of [...recentHistory, ...dailyHistory]) {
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
          const { rawBuffer, gzBuffer } = await downloadFirestoreSnapshotBuffer(sa, token, cand);
          const verification = await applyVerifiedBufferToDatabase(rawBuffer);

          lastUploadedSha256 =
            cand.sha256 || crypto.createHash('sha256').update(rawBuffer).digest('hex');
          syncState.status = 'ACTIVE';
          syncState.restoreStatus = 'RESTORED';
          syncState.lastRestoredAt = cand.updatedAt;
          syncState.lastSyncedAt = cand.updatedAt;
          syncState.rawSizeBytes = rawBuffer.length;
          syncState.compressedSizeBytes = gzBuffer.length;
          const fallbackNote = i > 0 ? ` [이전 정상 스냅샷 ${cand.generationId}로 폴백]` : '';
          syncState.message = `Firebase Firestore(${sa.projectId})에서 DB 복원 완료 (사용자 ${verification.userCount}명, 일정 ${verification.eventCount}개, 프로젝트 ${verification.projectCount}개)${fallbackNote}`;

          console.log(
            `✅ [CloudSync] Restored SQLite DB from Firebase (${sa.projectId}, gen=${cand.generationId || 'legacy'}) - Users: ${verification.userCount}, Events: ${verification.eventCount}, Projects: ${verification.projectCount}${fallbackNote}`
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

  // Final cross-database rescue: if Firestore failed on every retry, try Realtime Database mirror
  if (rtdbUrl) {
    try {
      const token = await getGoogleAccessToken(sa);
      const rescued = await tryRestoreFromRtdbOnStartup(sa, rtdbUrl, token);
      if (rescued) return 'RESTORED';
    } catch (rtdbErr: any) {
      console.warn('[CloudSync] RTDB rescue restore failed:', rtdbErr?.message || rtdbErr);
    }
  }

  const errMsg = (lastError as any)?.message || String(lastError || 'unknown error');
  syncState.status = 'ERROR';
  syncState.restoreStatus = 'FAILED';
  syncState.message = `복원 실패 (자동 백업 잠금됨${firestoreHadManifest ? ' · 원격 데이터 보호 중' : ''}): ${errMsg}`;
  console.error(
    `🚨 [CloudSync] CRITICAL: All startup restore attempts failed. Automatic backups are HARD-LOCKED to prevent overwriting remote data. Error: ${errMsg}`
  );
  return 'FAILED';
}

// ---------------------------------------------------------------------------
// Mirror snapshot to Firebase Realtime Database (best-effort dual-cloud copy)
// ---------------------------------------------------------------------------
async function mirrorSnapshotToRtdb(
  rtdbUrl: string,
  token: string,
  entry: BackupHistoryEntry,
  base64Str: string,
  nextRecent: BackupHistoryEntry[],
  nextDaily: BackupHistoryEntry[],
  evictedGenIds: string[]
): Promise<void> {
  try {
    await rtdbPutJson(
      rtdbUrl,
      `snapshots/${encodeURIComponent(entry.generationId)}`,
      {
        ...entry,
        dataBase64: base64Str,
      },
      token
    );

    await rtdbPutJson(
      rtdbUrl,
      'manifest',
      {
        ...entry,
        recentHistory: nextRecent,
        dailyHistory: nextDaily,
      },
      token
    );

    for (const oldGenId of evictedGenIds) {
      await rtdbDeletePath(rtdbUrl, `snapshots/${encodeURIComponent(oldGenId)}`, token).catch(
        () => {}
      );
    }

    syncState.rtdbMirrorEnabled = true;
    syncState.rtdbMirrorStatus = 'ACTIVE';
    syncState.rtdbMirrorMessage = `Realtime Database 이중화 백업 완료 (${(
      entry.compressedSizeBytes / 1024
    ).toFixed(1)} KB · 최근 ${nextRecent.length}세대 + 일별 ${nextDaily.length}일)`;
  } catch (err: any) {
    syncState.rtdbMirrorEnabled = true;
    syncState.rtdbMirrorStatus = 'ERROR';
    syncState.rtdbMirrorMessage = `Realtime Database 이중화 오류: ${err?.message || err}`;
    console.warn('[CloudSync] RTDB mirror backup error:', err?.message || err);
  }
}

export async function backupDatabaseToFirebase(reason = 'manual', force = false): Promise<boolean> {
  const sa = loadServiceAccountConfig();
  if (!sa) return false;
  const rtdbUrl = refreshRtdbMirrorConfigState();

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
    const remoteEvents = parseInt(existingFields?.eventCount?.integerValue || '0', 10);
    const remoteThoughts = parseInt(existingFields?.thoughtCount?.integerValue || '0', 10);
    const existingRecent = parseFirestoreHistoryField(existingFields, 'historyJson');
    const existingDaily = parseFirestoreHistoryField(existingFields, 'dailyHistoryJson');

    const remoteHasAnyData =
      remoteUsers > 0 || remoteProjects > 0 || remoteEvents > 0 || remoteThoughts > 0;
    const remoteHasRealData =
      remoteUsers > 1 || remoteProjects > 0 || remoteEvents > 0 || remoteThoughts > 0;

    // Guard 1: If we did not cleanly restore an existing snapshot, never overwrite a non-empty remote snapshot
    if (!force && syncState.restoreStatus !== 'RESTORED' && remoteHasAnyData) {
      console.warn(
        `🚨 [CloudSync] Blocking backup (reason=${reason}): remote snapshot exists (users=${remoteUsers}, events=${remoteEvents}, projects=${remoteProjects}) while restoreStatus=${syncState.restoreStatus}.`
      );
      return false;
    }

    // Guard 2: Refuse automatic overwrite of a populated remote DB with a blank/admin-only local DB
    const looksBlankOrAdminOnly =
      check.userCount <= 1 &&
      check.projectCount === 0 &&
      check.eventCount === 0 &&
      check.thoughtCount === 0;
    if (!force && looksBlankOrAdminOnly && remoteHasRealData) {
      console.warn(
        `🚨 [CloudSync] Blocking backup (reason=${reason}): refusing to overwrite populated remote DB (users=${remoteUsers}, events=${remoteEvents}, projects=${remoteProjects}, thoughts=${remoteThoughts}) with blank/admin-only local DB.`
      );
      return false;
    }

    // Guard 3: Refuse automatic backup if user count unexpectedly drops during non-user-deletion routes
    const isAdminUserDelete = reason.startsWith('DELETE /admin/users');
    if (!force && !isAdminUserDelete && remoteUsers >= 2 && check.userCount < remoteUsers) {
      console.warn(
        `🚨 [CloudSync] Blocking backup (reason=${reason}): unexpected user count drop (${remoteUsers} -> ${check.userCount}) outside admin user deletion.`
      );
      return false;
    }

    // Guard 4: Refuse automatic backup if events suddenly drop from >= 5 to 0
    if (!force && remoteEvents >= 5 && check.eventCount === 0) {
      console.warn(
        `🚨 [CloudSync] Blocking backup (reason=${reason}): sudden calendar_events wipe (${remoteEvents} -> 0).`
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

    // Immutable generation ID: never overwrite in-place chunks of any live/historical snapshot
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

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const dayKey = getJstDateStr(nowDate);
    const newEntry: BackupHistoryEntry = {
      generationId,
      chunkCount: chunks.length,
      rawSizeBytes: rawSize,
      compressedSizeBytes: compressedSize,
      userCount: check.userCount,
      projectCount: check.projectCount,
      eventCount: check.eventCount,
      thoughtCount: check.thoughtCount,
      spaceCount: check.spaceCount,
      sha256,
      updatedAt: nowIso,
      dayKey,
      reason,
    };

    const nextRecent = [newEntry, ...existingRecent].slice(0, MAX_RECENT_GENERATIONS);
    const evictedRecent = [newEntry, ...existingRecent].slice(MAX_RECENT_GENERATIONS);

    const dailyResult = mergeDailyHistory(existingDaily, newEntry);
    const nextDaily = dailyResult.kept;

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
        eventCount: { integerValue: String(check.eventCount) },
        thoughtCount: { integerValue: String(check.thoughtCount) },
        spaceCount: { integerValue: String(check.spaceCount) },
        sha256: { stringValue: sha256 },
        updatedAt: { stringValue: nowIso },
        dayKey: { stringValue: dayKey },
        reason: { stringValue: reason },
        historyJson: { stringValue: JSON.stringify(nextRecent) },
        dailyHistoryJson: { stringValue: JSON.stringify(nextDaily) },
      },
      token
    );

    // Only delete evicted chunks that are no longer referenced by EITHER recent OR daily history
    const liveGenIds = new Set<string>([
      ...nextRecent.map((e) => e.generationId),
      ...nextDaily.map((e) => e.generationId),
    ]);
    const evictedMap = new Map<string, BackupHistoryEntry>();
    for (const old of [...evictedRecent, ...dailyResult.evicted]) {
      if (!liveGenIds.has(old.generationId)) {
        evictedMap.set(old.generationId, old);
      }
    }

    for (const old of evictedMap.values()) {
      for (let i = 0; i < old.chunkCount; i++) {
        await firestoreDeleteDoc(sa, getChunkDocId(old.generationId, i), token).catch(() => {});
      }
    }

    // Best-effort dual-cloud mirror to Realtime Database (when FIREBASE_DATABASE_URL is configured)
    if (rtdbUrl) {
      await mirrorSnapshotToRtdb(
        rtdbUrl,
        token,
        newEntry,
        base64Str,
        nextRecent,
        nextDaily,
        Array.from(evictedMap.keys())
      );
    }

    lastUploadedSha256 = sha256;
    syncState.status = 'ACTIVE';
    syncState.restoreStatus = 'RESTORED';
    syncState.lastSyncedAt = nowIso;
    syncState.lastReason = reason;
    syncState.rawSizeBytes = rawSize;
    syncState.compressedSizeBytes = compressedSize;
    syncState.recentSnapshotCount = nextRecent.length;
    syncState.dailySnapshotCount = nextDaily.length;
    syncState.snapshotGenerationCount = liveGenIds.size;
    syncState.message = `Firebase Firestore(${sa.projectId}) PITR 자동 백업 가동 중 (${(
      compressedSize / 1024
    ).toFixed(1)} KB · 최근 ${nextRecent.length}개 + 일별 ${nextDaily.length}일 보관)`;

    console.log(
      `☁️ [CloudSync] Backed up SQLite DB to Firebase (gen=${generationId}, ${(rawSize / 1024).toFixed(1)}KB -> ${(
        compressedSize / 1024
      ).toFixed(1)}KB, users=${check.userCount}, events=${check.eventCount}, reason=${reason}, recent=${nextRecent.length}, daily=${nextDaily.length})`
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

// ---------------------------------------------------------------------------
// App-level PITR API helpers (List / Restore / Download historical snapshots)
// ---------------------------------------------------------------------------
export async function listCloudSnapshots(): Promise<{
  activeGenerationId: string | null;
  recent: BackupHistoryEntry[];
  daily: BackupHistoryEntry[];
  source: 'FIRESTORE' | 'RTDB' | 'NONE';
}> {
  const sa = loadServiceAccountConfig();
  if (!sa) {
    return { activeGenerationId: null, recent: [], daily: [], source: 'NONE' };
  }
  const token = await getGoogleAccessToken(sa);
  const rtdbUrl = refreshRtdbMirrorConfigState();

  try {
    const manifestDoc = await firestoreGetDoc(sa, 'manifest', token);
    const fields = manifestDoc?.fields;
    if (fields && fields.chunkCount) {
      const activeGenerationId = fields.generationId?.stringValue || null;
      const recent = parseFirestoreHistoryField(fields, 'historyJson');
      const daily = parseFirestoreHistoryField(fields, 'dailyHistoryJson');
      return { activeGenerationId, recent, daily, source: 'FIRESTORE' };
    }
  } catch (err: any) {
    console.warn('[CloudSync] listCloudSnapshots Firestore read failed:', err?.message || err);
  }

  if (rtdbUrl) {
    const manifest = await rtdbGetJson(rtdbUrl, 'manifest', token);
    if (manifest && manifest.generationId) {
      return {
        activeGenerationId: String(manifest.generationId),
        recent: normalizeHistoryEntries(manifest.recentHistory),
        daily: normalizeHistoryEntries(manifest.dailyHistory),
        source: 'RTDB',
      };
    }
  }

  return { activeGenerationId: null, recent: [], daily: [], source: 'NONE' };
}

async function fetchCloudSnapshotBufferByGenerationId(
  generationId: string
): Promise<{ rawBuffer: Buffer; entry: BackupHistoryEntry }> {
  const sa = loadServiceAccountConfig();
  if (!sa) throw new Error('Firebase 서비스 계정이 설정되지 않았습니다.');
  const token = await getGoogleAccessToken(sa);
  const rtdbUrl = refreshRtdbMirrorConfigState();

  const listing = await listCloudSnapshots();
  const entry =
    listing.recent.find((e) => e.generationId === generationId) ||
    listing.daily.find((e) => e.generationId === generationId);

  if (!entry) {
    throw new Error('선택한 스냅샷을 찾을 수 없습니다 (보관 기간이 만료되었을 수 있습니다).');
  }

  try {
    const { rawBuffer } = await downloadFirestoreSnapshotBuffer(sa, token, {
      generationId: entry.generationId,
      chunkCount: entry.chunkCount,
      sha256: entry.sha256,
    });
    return { rawBuffer, entry };
  } catch (fsErr: any) {
    if (rtdbUrl) {
      const { rawBuffer } = await downloadRtdbSnapshotBuffer(
        rtdbUrl,
        token,
        entry.generationId,
        entry.sha256
      );
      return { rawBuffer, entry };
    }
    throw fsErr;
  }
}

export async function restoreDatabaseFromCloudSnapshot(
  generationId: string,
  afterReload?: () => void
): Promise<{
  entry: BackupHistoryEntry;
  restored: SqliteVerificationResult;
}> {
  const { rawBuffer, entry } = await fetchCloudSnapshotBufferByGenerationId(generationId);
  const restored = await applyVerifiedBufferToDatabase(rawBuffer, afterReload);

  lastUploadedSha256 = null;
  syncState.restoreStatus = 'RESTORED';
  syncState.status = 'ACTIVE';
  syncState.rawSizeBytes = rawBuffer.length;
  syncState.lastRestoredAt = new Date().toISOString();
  syncState.message = `시점 복원 완료 (${entry.updatedAt.slice(0, 19).replace('T', ' ')} · 사용자 ${restored.userCount}명, 일정 ${restored.eventCount}개)`;

  return { entry, restored };
}

export async function exportCloudSnapshotToFile(generationId: string): Promise<{
  filePath: string;
  sizeBytes: number;
  filename: string;
  entry: BackupHistoryEntry;
}> {
  const { rawBuffer, entry } = await fetchCloudSnapshotBufferByGenerationId(generationId);
  const tempPath = path.resolve(
    os.tmpdir(),
    `mindmap_pitr_export_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.db`
  );
  fs.writeFileSync(tempPath, rawBuffer);
  const check = verifySqliteFile(tempPath);
  if (!check.valid) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {}
    throw new Error(`스냅샷 검증 실패: ${check.error}`);
  }
  const safeDay = entry.dayKey.replace(/[^0-9-]/g, '');
  const safeGen = entry.generationId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
  return {
    filePath: tempPath,
    sizeBytes: rawBuffer.length,
    filename: `mindsync-pitr-${safeDay}-${safeGen}.db`,
    entry,
  };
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
    const uptimeSec = Math.floor(process.uptime());
    const sa = loadServiceAccountConfig();
    if (!sa) {
      console.log(`[Process] Received ${signal} (uptime=${uptimeSec}s), exiting.`);
      process.exit(0);
      return;
    }
    if (syncState.restoreStatus !== 'RESTORED' && syncState.restoreStatus !== 'NO_REMOTE_SNAPSHOT') {
      console.warn(
        `☁️ [CloudSync] Received ${signal} (uptime=${uptimeSec}s); skipping shutdown backup (restoreStatus=${syncState.restoreStatus}) to protect remote data.`
      );
      process.exit(0);
      return;
    }
    console.log(
      `☁️ [CloudSync] Received ${signal} (uptime=${uptimeSec}s), flushing final DB backup to Firebase...`
    );
    const deadlineMs = Date.now() + SHUTDOWN_FLUSH_TIMEOUT_MS;
    try {
      while (isSyncInProgress && Date.now() < deadlineMs - 1500) {
        await sleep(150);
      }
      const remainingMs = Math.max(500, deadlineMs - Date.now());
      await Promise.race([
        backupDatabaseToFirebase(`shutdown_${signal}`, false),
        sleep(remainingMs),
      ]);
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
  eventCount: number;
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
    eventCount: check.eventCount,
    filename: `mindsync-backup-${stamp}.db`,
  };
}

export async function restoreDatabaseFromLocalFile(
  uploadedPath: string,
  afterReload?: () => void
): Promise<{
  userCount: number;
  projectCount: number;
  eventCount: number;
  thoughtCount: number;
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
    syncState.message = `로컬 SQLite 파일에서 DB 복원 완료 (사용자 ${check.userCount}명, 일정 ${check.eventCount}개, 프로젝트 ${check.projectCount}개)`;
    return {
      userCount: check.userCount,
      projectCount: check.projectCount,
      eventCount: check.eventCount,
      thoughtCount: check.thoughtCount,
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
