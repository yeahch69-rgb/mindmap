import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import type { Response } from 'express';
import { getFirebaseAuthContext, isCloudSyncDisabled } from '../db/cloudSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let resolvedBucketName: string | null = null;
let bucketResolvePromise: Promise<string | null> | null = null;
const STORAGE_META_TIMEOUT_MS = 10_000;
const STORAGE_UPLOAD_TIMEOUT_MS = 60_000;
const STORAGE_STREAM_CONNECT_TIMEOUT_MS = 20_000;

async function resolveStorageBucket(projectId: string, accessToken: string): Promise<string | null> {
  const explicit = (
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.VITE_FIREBASE_STORAGE_BUCKET ||
    ''
  ).trim();
  if (explicit) return explicit;
  if (resolvedBucketName) return resolvedBucketName;
  if (bucketResolvePromise) return bucketResolvePromise;

  bucketResolvePromise = (async () => {
    const candidates = [
      `${projectId}.firebasestorage.app`,
      `${projectId}.appspot.com`,
    ];
    for (const bucket of candidates) {
      try {
        const res = await fetch(
          `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(STORAGE_META_TIMEOUT_MS),
          }
        );
        if (res.ok) {
          resolvedBucketName = bucket;
          console.log(`☁️ [Firebase Storage] Connected bucket: ${bucket}`);
          return bucket;
        }
      } catch {
        // try next candidate
      }
    }
    // Fallback to new default bucket name
    resolvedBucketName = candidates[0];
    return resolvedBucketName;
  })().finally(() => {
    bucketResolvePromise = null;
  });

  return bucketResolvePromise;
}

export async function uploadBufferToStorage(
  buffer: Buffer,
  storagePath: string,
  contentType: string,
  _metadata?: Record<string, string>
): Promise<{ success: boolean; storagePath: string; error?: string }> {
  const cleanPath = storagePath.replace(/^\/+/, '');
  if (isCloudSyncDisabled()) {
    return { success: false, storagePath: cleanPath, error: 'Cloud sync disabled' };
  }

  const auth = await getFirebaseAuthContext();
  if (!auth) {
    return { success: false, storagePath: cleanPath, error: 'Firebase service account not configured' };
  }

  const bucket = await resolveStorageBucket(auth.projectId, auth.accessToken);
  if (!bucket) {
    return { success: false, storagePath: cleanPath, error: 'No Firebase Storage bucket available' };
  }

  try {
    const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(
      bucket
    )}/o?uploadType=media&name=${encodeURIComponent(cleanPath)}`;

    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        'Content-Type': contentType || 'application/octet-stream',
        'Content-Length': String(buffer.length),
      },
      body: new Uint8Array(buffer),
      signal: AbortSignal.timeout(STORAGE_UPLOAD_TIMEOUT_MS),
    });

    if (!res.ok) {
      const txt = await res.text();
      console.warn(`[Firebase Storage] Upload failed (${res.status}) for ${cleanPath}:`, txt.slice(0, 300));
      return { success: false, storagePath: cleanPath, error: `HTTP ${res.status}` };
    }

    return { success: true, storagePath: cleanPath };
  } catch (err: any) {
    console.warn(`[Firebase Storage] Upload error for ${cleanPath}:`, err?.message || err);
    return { success: false, storagePath: cleanPath, error: err?.message || 'Upload error' };
  }
}

export async function deleteStorageFile(storagePath: string): Promise<boolean> {
  const cleanPath = storagePath.replace(/^\/+/, '');
  if (!cleanPath || isCloudSyncDisabled()) return false;

  const auth = await getFirebaseAuthContext();
  if (!auth) return false;

  const bucket = await resolveStorageBucket(auth.projectId, auth.accessToken);
  if (!bucket) return false;

  try {
    const deleteUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(
      bucket
    )}/o/${encodeURIComponent(cleanPath)}`;
    const res = await fetch(deleteUrl, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      signal: AbortSignal.timeout(STORAGE_META_TIMEOUT_MS),
    });
    return res.ok || res.status === 404;
  } catch (err: any) {
    console.warn(`[Firebase Storage] Delete error for ${cleanPath}:`, err?.message || err);
    return false;
  }
}

/**
 * Streams a file from Firebase Storage directly to the HTTP response while simultaneously restoring it
 * into the local disk cache (`localCachePath`) so future reads are instant and survive Render sleep/redeploys.
 */
export async function streamFromStorageWithLocalCache(
  storagePath: string,
  localCachePath: string,
  res: Response,
  opts: {
    contentType?: string;
    cacheControl?: string;
    contentDisposition?: string;
  } = {}
): Promise<boolean> {
  const cleanPath = storagePath.replace(/^\/+/, '');
  if (!cleanPath) return false;

  const auth = await getFirebaseAuthContext();
  if (!auth) return false;

  const bucket = await resolveStorageBucket(auth.projectId, auth.accessToken);
  if (!bucket) return false;

  try {
    const mediaUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(
      bucket
    )}/o/${encodeURIComponent(cleanPath)}?alt=media`;

    const connectController = new AbortController();
    const connectTimer = setTimeout(() => connectController.abort(), STORAGE_STREAM_CONNECT_TIMEOUT_MS);
    let cloudRes: globalThis.Response;
    try {
      cloudRes = await fetch(mediaUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${auth.accessToken}` },
        signal: connectController.signal,
      });
    } finally {
      clearTimeout(connectTimer);
    }

    if (!cloudRes.ok || !cloudRes.body) {
      return false;
    }

    const contentType =
      opts.contentType || cloudRes.headers.get('content-type') || 'application/octet-stream';
    const contentLength = cloudRes.headers.get('content-length');

    res.setHeader('Content-Type', contentType);
    if (opts.cacheControl) res.setHeader('Cache-Control', opts.cacheControl);
    if (opts.contentDisposition) res.setHeader('Content-Disposition', opts.contentDisposition);
    if (contentLength) res.setHeader('Content-Length', contentLength);

    const nodeStream = Readable.fromWeb(cloudRes.body as any);

    try {
      fs.mkdirSync(path.dirname(localCachePath), { recursive: true });
      const tmpPath = `${localCachePath}.tmp_${Date.now()}`;
      const writeStream = fs.createWriteStream(tmpPath);
      writeStream.on('finish', () => {
        try {
          fs.renameSync(tmpPath, localCachePath);
        } catch {
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          } catch {}
        }
      });
      writeStream.on('error', () => {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
      });
      nodeStream.pipe(writeStream);
    } catch {
      // ignore cache write failure; still stream directly to client
    }

    await new Promise<void>((resolve, reject) => {
      nodeStream.on('error', reject);
      res.on('close', resolve);
      res.on('finish', resolve);
      nodeStream.pipe(res);
    });
    return true;
  } catch (err: any) {
    console.warn(`[Firebase Storage] Stream error for ${cleanPath}:`, err?.message || err);
    return false;
  }
}

export async function syncLocalUploadsToFirebaseStorage(): Promise<void> {
  if (isCloudSyncDisabled()) return;
  const auth = await getFirebaseAuthContext();
  if (!auth) return;
  const bucket = await resolveStorageBucket(auth.projectId, auth.accessToken);
  if (!bucket) return;

  const uploadsBase = path.resolve(__dirname, '../../uploads');
  const folderPath = path.join(uploadsBase, 'shared-attachments');
  if (!fs.existsSync(folderPath)) return;

  try {
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    for (const dirent of entries) {
      if (!dirent.isFile() || dirent.name.includes('.tmp_')) continue;
      const storagePath = `shared-attachments/${dirent.name}`;
      const metaUrl = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(
        bucket
      )}/o/${encodeURIComponent(storagePath)}`;
      try {
        const existsRes = await fetch(metaUrl, {
          method: 'GET',
          headers: { Authorization: `Bearer ${auth.accessToken}` },
          signal: AbortSignal.timeout(STORAGE_META_TIMEOUT_MS),
        });
        if (existsRes.ok) continue;
        const buf = fs.readFileSync(path.join(folderPath, dirent.name));
        const ext = path.extname(dirent.name).toLowerCase();
        let contentType = 'application/octet-stream';
        if (['.jpg', '.jpeg'].includes(ext)) contentType = 'image/jpeg';
        else if (ext === '.png') contentType = 'image/png';
        else if (ext === '.gif') contentType = 'image/gif';
        else if (ext === '.webp') contentType = 'image/webp';
        else if (ext === '.pdf') contentType = 'application/pdf';
        await uploadBufferToStorage(buf, storagePath, contentType);
      } catch {
        // continue syncing other files
      }
    }
  } catch {
    // ignore scan errors
  }
}
