import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { db } from '../db/database.js';
import { isCloudSyncDisabled } from '../db/cloudSync.js';
import {
  uploadBufferToStorage,
  deleteStorageFile,
} from './firebaseStorage.js';
import {
  CrossEntityType,
  getConnectedCluster,
} from '../utils/crossLinkSync.js';
import { broadcastSpaceUpdate } from '../utils/spaceRealtime.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SHARED_ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024; // 50MB per file
export const SHARED_ATTACHMENT_MAX_TOTAL_BYTES = 100 * 1024 * 1024; // 100MB total per upload/entity
export const SHARED_ATTACHMENT_MAX_FILES_PER_UPLOAD = 30; // 30 files max
export const SHARED_ATTACHMENTS_SUBDIR = 'shared-attachments';
export const SHARED_ATTACHMENTS_DIR = path.resolve(
  __dirname,
  '../../uploads',
  SHARED_ATTACHMENTS_SUBDIR
);

if (!fs.existsSync(SHARED_ATTACHMENTS_DIR)) {
  fs.mkdirSync(SHARED_ATTACHMENTS_DIR, { recursive: true });
}

export type AttachmentEntityType =
  | 'EVENT'
  | 'EVENT_COMMENT'
  | 'EVENT_SUB_EVENT'
  | 'THOUGHT'
  | 'THOUGHT_COMMENT'
  | 'PROJECT'
  | 'IDEA'
  | 'ENTRY';

export const VALID_ATTACHMENT_ENTITY_TYPES = new Set<AttachmentEntityType>([
  'EVENT',
  'EVENT_COMMENT',
  'EVENT_SUB_EVENT',
  'THOUGHT',
  'THOUGHT_COMMENT',
  'PROJECT',
  'IDEA',
  'ENTRY',
]);

const SYNCABLE_CROSS_TYPES = new Set<string>(['EVENT', 'THOUGHT', 'PROJECT', 'IDEA', 'ENTRY']);

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.wmv',
  '.flv',
  '.m4v',
  '.3gp',
  '.mpeg',
  '.mpg',
  '.ts',
]);

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.heic',
  '.heif',
  '.avif',
]);

export interface SharedAttachmentDto {
  id: number;
  storage_key: string;
  url: string;
  download_url: string;
  original_name: string;
  mime_type: string;
  file_size: number;
  is_image: boolean;
  uploaded_by: number | null;
  ref_count: number;
  created_at: string;
}

export function decodeOriginalFilename(rawName: string): string {
  const safeRaw = String(rawName || 'file');
  try {
    const decoded = Buffer.from(safeRaw, 'latin1').toString('utf8');
    if (decoded && !decoded.includes('\uFFFD') && decoded !== safeRaw) {
      return decoded.trim() || 'file';
    }
  } catch {
    // ignore decode failure
  }
  return safeRaw.trim() || 'file';
}

export function isVideoFile(mimeType: string, originalName: string): boolean {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.startsWith('video/')) return true;
  const ext = path.extname(originalName || '').toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

export function isPreviewableImage(mimeType: string, originalName: string): boolean {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.startsWith('image/') && !mime.includes('svg')) return true;
  const ext = path.extname(originalName || '').toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

export function sanitizeAttachmentIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<number>();
  for (const item of raw) {
    const id = Number(item);
    if (Number.isInteger(id) && id > 0) unique.add(id);
  }
  return Array.from(unique);
}

export function formatAttachmentRow(row: any): SharedAttachmentDto {
  const id = Number(row.id);
  const storageKey = String(row.storage_key || '');
  const cleanKey = storageKey.replace(/^\/+/, '');
  return {
    id,
    storage_key: cleanKey,
    url: `/uploads/${cleanKey}`,
    download_url: `/api/shared-attachments/${id}/download`,
    original_name: String(row.original_name || 'file'),
    mime_type: String(row.mime_type || 'application/octet-stream'),
    file_size: Number(row.file_size || 0),
    is_image: Boolean(row.is_image),
    uploaded_by: row.uploaded_by ? Number(row.uploaded_by) : null,
    ref_count: Number(row.ref_count || 0),
    created_at: String(row.created_at || ''),
  };
}

export async function saveUploadedAttachment(
  file: {
    originalname: string;
    mimetype: string;
    size: number;
    buffer: Buffer;
  },
  uploadedBy: number
): Promise<SharedAttachmentDto> {
  const originalName = decodeOriginalFilename(file.originalname);
  const mimeType = String(file.mimetype || 'application/octet-stream').trim() || 'application/octet-stream';

  if (isVideoFile(mimeType, originalName)) {
    const err: any = new Error('VIDEO_NOT_ALLOWED');
    err.status = 400;
    err.code = 'VIDEO_NOT_ALLOWED';
    throw err;
  }

  if (file.size > SHARED_ATTACHMENT_MAX_BYTES) {
    const err: any = new Error('FILE_TOO_LARGE');
    err.status = 400;
    err.code = 'FILE_TOO_LARGE';
    throw err;
  }

  const ext = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 12);
  const uniqueName = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
  const storageKey = `${SHARED_ATTACHMENTS_SUBDIR}/${uniqueName}`;
  const localFilePath = path.join(SHARED_ATTACHMENTS_DIR, uniqueName);
  const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const isImage = isPreviewableImage(mimeType, originalName) ? 1 : 0;

  let localSaved = false;
  try {
    if (!fs.existsSync(SHARED_ATTACHMENTS_DIR)) {
      fs.mkdirSync(SHARED_ATTACHMENTS_DIR, { recursive: true });
    }
    fs.writeFileSync(localFilePath, file.buffer);
    localSaved = true;
  } catch (err: any) {
    console.warn('[SharedAttachments] Local disk write warning:', err?.message || err);
  }

  let cloudSaved = false;
  if (!isCloudSyncDisabled()) {
    const cloudRes = await uploadBufferToStorage(file.buffer, storageKey, mimeType, {
      originalName,
      uploadedBy: String(uploadedBy),
    });
    cloudSaved = cloudRes.success;
  }

  if (!localSaved && !cloudSaved) {
    throw new Error('Failed to store attachment to both local disk and Firebase Storage');
  }

  const provider = cloudSaved ? 'FIREBASE' : 'LOCAL';
  const result = db
    .prepare(`
      INSERT INTO shared_attachments (
        storage_key, original_name, mime_type, file_size, is_image, sha256, storage_provider, uploaded_by, ref_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .run(storageKey, originalName, mimeType, file.size, isImage, sha256, provider, uploadedBy);

  const created = db
    .prepare('SELECT * FROM shared_attachments WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as any;

  return formatAttachmentRow(created);
}

export async function purgePhysicalStorageKeys(storageKeys: string[]): Promise<void> {
  const uniqueKeys = Array.from(new Set(storageKeys.map((k) => String(k || '').replace(/^\/+/, '')).filter(Boolean)));
  if (uniqueKeys.length === 0) return;

  const uploadsRoot = path.resolve(__dirname, '../../uploads');
  for (const key of uniqueKeys) {
    if (key.includes('..')) continue;
    const localPath = path.resolve(uploadsRoot, key);
    if (localPath.startsWith(uploadsRoot)) {
      try {
        if (fs.existsSync(localPath)) {
          fs.unlinkSync(localPath);
        }
      } catch (err: any) {
        console.warn('[SharedAttachments] Local unlink warning:', key, err?.message || err);
      }
    }

    if (!isCloudSyncDisabled()) {
      try {
        await deleteStorageFile(key);
      } catch (err: any) {
        console.warn('[SharedAttachments] Firebase Storage delete warning:', key, err?.message || err);
      }
    }
  }
}

function recomputeAndCollectZeroRefKeys(attachmentIds: number[]): string[] {
  const uniqueIds = Array.from(new Set(attachmentIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) return [];

  const keysToPurge: string[] = [];
  const countStmt = db.prepare('SELECT COUNT(*) as c FROM shared_attachment_refs WHERE attachment_id = ?');
  const getKeyStmt = db.prepare('SELECT storage_key FROM shared_attachments WHERE id = ?');
  const updateCountStmt = db.prepare('UPDATE shared_attachments SET ref_count = ? WHERE id = ?');
  const deleteAttStmt = db.prepare('DELETE FROM shared_attachments WHERE id = ?');

  for (const attId of uniqueIds) {
    const row = getKeyStmt.get(attId) as { storage_key: string } | undefined;
    if (!row) continue;
    const c = Number((countStmt.get(attId) as { c: number } | undefined)?.c || 0);
    if (c <= 0) {
      deleteAttStmt.run(attId);
      keysToPurge.push(row.storage_key);
    } else {
      updateCountStmt.run(c, attId);
    }
  }
  return keysToPurge;
}

export function getAttachmentsForEntities(
  entityType: AttachmentEntityType,
  entityIds: number[]
): Record<number, SharedAttachmentDto[]> {
  const cleanIds = Array.from(new Set(entityIds.filter((id) => Number.isInteger(id) && id > 0)));
  const result: Record<number, SharedAttachmentDto[]> = {};
  if (cleanIds.length === 0) return result;

  const placeholders = cleanIds.map(() => '?').join(',');
  const rows = db
    .prepare(`
      SELECT r.entity_id, a.*
      FROM shared_attachment_refs r
      INNER JOIN shared_attachments a ON a.id = r.attachment_id
      WHERE r.entity_type = ? AND r.entity_id IN (${placeholders})
      ORDER BY r.sort_order ASC, r.id ASC
    `)
    .all(entityType, ...cleanIds) as any[];

  for (const row of rows) {
    const eid = Number(row.entity_id);
    if (!result[eid]) result[eid] = [];
    result[eid].push(formatAttachmentRow(row));
  }
  return result;
}

export function getAttachmentsForEntity(
  entityType: AttachmentEntityType,
  entityId: number
): SharedAttachmentDto[] {
  return getAttachmentsForEntities(entityType, [entityId])[entityId] || [];
}

export function linkAttachmentsToEntity(
  entityType: AttachmentEntityType,
  entityId: number,
  attachmentIds: number[],
  actorId: number | null
): SharedAttachmentDto[] {
  const cleanIds = sanitizeAttachmentIds(attachmentIds);
  if (cleanIds.length === 0) return getAttachmentsForEntity(entityType, entityId);

  const tx = db.transaction(() => {
    const maxSortRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM shared_attachment_refs WHERE entity_type = ? AND entity_id = ?')
      .get(entityType, entityId) as { m: number };
    let nextSort = Number(maxSortRow?.m ?? -1) + 1;

    const existsStmt = db.prepare('SELECT id FROM shared_attachments WHERE id = ?');
    const insertRefStmt = db.prepare(`
      INSERT OR IGNORE INTO shared_attachment_refs (attachment_id, entity_type, entity_id, sort_order, created_by)
      VALUES (?, ?, ?, ?, ?)
    `);
    const countStmt = db.prepare('SELECT COUNT(*) as c FROM shared_attachment_refs WHERE attachment_id = ?');
    const updateCountStmt = db.prepare('UPDATE shared_attachments SET ref_count = ? WHERE id = ?');

    for (const attId of cleanIds) {
      if (!existsStmt.get(attId)) continue;
      const res = insertRefStmt.run(attId, entityType, entityId, nextSort, actorId);
      if (res.changes > 0) {
        nextSort += 1;
        const c = Number((countStmt.get(attId) as { c: number } | undefined)?.c || 0);
        updateCountStmt.run(c, attId);
      }
    }
  });
  tx();

  return getAttachmentsForEntity(entityType, entityId);
}

export function copyAttachmentRefs(
  sourceType: AttachmentEntityType,
  sourceId: number,
  targetType: AttachmentEntityType,
  targetId: number,
  actorId: number | null
): number[] {
  const sourceRefs = db
    .prepare(`
      SELECT attachment_id FROM shared_attachment_refs
      WHERE entity_type = ? AND entity_id = ?
      ORDER BY sort_order ASC, id ASC
    `)
    .all(sourceType, sourceId) as Array<{ attachment_id: number }>;

  const ids = sourceRefs.map((r) => Number(r.attachment_id));
  if (ids.length === 0) return [];
  linkAttachmentsToEntity(targetType, targetId, ids, actorId);
  return ids;
}

export function propagateAddedAttachmentsToCluster(
  originType: AttachmentEntityType,
  originId: number,
  addedAttachmentIds: number[],
  actorId: number | null
): { spaceIds: number[]; projectIds: number[] } {
  const cleanIds = sanitizeAttachmentIds(addedAttachmentIds);
  if (cleanIds.length === 0 || !SYNCABLE_CROSS_TYPES.has(originType)) {
    return { spaceIds: [], projectIds: [] };
  }

  const connected = getConnectedCluster(originType as CrossEntityType, originId);
  if (connected.length === 0) {
    return { spaceIds: [], projectIds: [] };
  }

  const affectedSpaceIds = new Set<number>();
  const affectedProjectIds = new Set<number>();

  const tx = db.transaction(() => {
    const existsStmt = db.prepare('SELECT id FROM shared_attachments WHERE id = ?');
    const insertRefStmt = db.prepare(`
      INSERT OR IGNORE INTO shared_attachment_refs (attachment_id, entity_type, entity_id, sort_order, created_by)
      VALUES (?, ?, ?, ?, ?)
    `);
    const maxSortStmt = db.prepare(
      'SELECT COALESCE(MAX(sort_order), -1) as m FROM shared_attachment_refs WHERE entity_type = ? AND entity_id = ?'
    );
    const countStmt = db.prepare('SELECT COUNT(*) as c FROM shared_attachment_refs WHERE attachment_id = ?');
    const updateCountStmt = db.prepare('UPDATE shared_attachments SET ref_count = ? WHERE id = ?');

    const touchedAttIds = new Set<number>();

    for (const node of connected) {
      let spaceId: number | null = null;
      let projectId: number | null = null;

      if (node.type === 'THOUGHT') {
        const r = db.prepare('SELECT space_id FROM shared_thoughts WHERE id = ?').get(node.id) as { space_id: number } | undefined;
        if (!r) continue;
        spaceId = Number(r.space_id);
      } else if (node.type === 'EVENT') {
        const r = db.prepare('SELECT space_id FROM calendar_events WHERE id = ?').get(node.id) as { space_id: number } | undefined;
        if (!r) continue;
        spaceId = Number(r.space_id);
      } else if (node.type === 'PROJECT') {
        const r = db.prepare('SELECT id FROM journal_projects WHERE id = ?').get(node.id) as { id: number } | undefined;
        if (!r) continue;
        projectId = Number(r.id);
      } else if (node.type === 'IDEA') {
        const r = db.prepare('SELECT project_id FROM journal_ideas WHERE id = ?').get(node.id) as { project_id: number } | undefined;
        if (!r) continue;
        projectId = Number(r.project_id);
      } else if (node.type === 'ENTRY') {
        const r = db.prepare('SELECT project_id FROM journal_entries WHERE id = ?').get(node.id) as { project_id: number } | undefined;
        if (!r) continue;
        projectId = Number(r.project_id);
      }

      let nextSort = Number((maxSortStmt.get(node.type, node.id) as { m: number } | undefined)?.m ?? -1) + 1;
      let nodeChanged = false;
      for (const attId of cleanIds) {
        if (!existsStmt.get(attId)) continue;
        const ins = insertRefStmt.run(attId, node.type, node.id, nextSort, actorId);
        if (ins.changes > 0) {
          nextSort += 1;
          nodeChanged = true;
          touchedAttIds.add(attId);
        }
      }

      if (nodeChanged) {
        if (spaceId) affectedSpaceIds.add(spaceId);
        if (projectId) affectedProjectIds.add(projectId);
      }
    }

    for (const attId of touchedAttIds) {
      const c = Number((countStmt.get(attId) as { c: number } | undefined)?.c || 0);
      updateCountStmt.run(c, attId);
    }
  });
  tx();

  const spaceIds = Array.from(affectedSpaceIds);
  for (const sid of spaceIds) {
    broadcastSpaceUpdate(sid, 'CROSS_SYNC_UPDATED', { originType, originId, actorId });
  }

  return { spaceIds, projectIds: Array.from(affectedProjectIds) };
}

export async function updateEntityAttachments(
  entityType: AttachmentEntityType,
  entityId: number,
  nextAttachmentIds: number[],
  actorId: number | null
): Promise<SharedAttachmentDto[]> {
  const desiredIds = sanitizeAttachmentIds(nextAttachmentIds);
  const desiredSet = new Set(desiredIds);

  const existingRows = db
    .prepare('SELECT attachment_id FROM shared_attachment_refs WHERE entity_type = ? AND entity_id = ?')
    .all(entityType, entityId) as Array<{ attachment_id: number }>;
  const existingSet = new Set(existingRows.map((r) => Number(r.attachment_id)));

  const addedIds = desiredIds.filter((id) => !existingSet.has(id));
  const removedIds = Array.from(existingSet).filter((id) => !desiredSet.has(id));

  let keysToPurge: string[] = [];

  const tx = db.transaction(() => {
    const existsStmt = db.prepare('SELECT id FROM shared_attachments WHERE id = ?');
    const insertRefStmt = db.prepare(`
      INSERT OR IGNORE INTO shared_attachment_refs (attachment_id, entity_type, entity_id, sort_order, created_by)
      VALUES (?, ?, ?, ?, ?)
    `);
    const updateSortStmt = db.prepare(`
      UPDATE shared_attachment_refs SET sort_order = ?
      WHERE attachment_id = ? AND entity_type = ? AND entity_id = ?
    `);
    const deleteRefStmt = db.prepare(`
      DELETE FROM shared_attachment_refs
      WHERE attachment_id = ? AND entity_type = ? AND entity_id = ?
    `);

    for (const attId of removedIds) {
      deleteRefStmt.run(attId, entityType, entityId);
    }

    desiredIds.forEach((attId, idx) => {
      if (!existsStmt.get(attId)) return;
      if (!existingSet.has(attId)) {
        insertRefStmt.run(attId, entityType, entityId, idx, actorId);
      } else {
        updateSortStmt.run(idx, attId, entityType, entityId);
      }
    });

    const touched = Array.from(new Set([...addedIds, ...removedIds]));
    keysToPurge = recomputeAndCollectZeroRefKeys(touched);
  });
  tx();

  if (addedIds.length > 0) {
    propagateAddedAttachmentsToCluster(entityType, entityId, addedIds, actorId);
  }

  if (keysToPurge.length > 0) {
    await purgePhysicalStorageKeys(keysToPurge);
  }

  return getAttachmentsForEntity(entityType, entityId);
}

export async function detachAttachmentFromEntity(
  entityType: AttachmentEntityType,
  entityId: number,
  attachmentId: number
): Promise<{ detached: boolean; purgedPhysical: boolean }> {
  let detached = false;
  let keysToPurge: string[] = [];

  const tx = db.transaction(() => {
    const res = db
      .prepare('DELETE FROM shared_attachment_refs WHERE attachment_id = ? AND entity_type = ? AND entity_id = ?')
      .run(attachmentId, entityType, entityId);
    detached = res.changes > 0;
    if (detached) {
      keysToPurge = recomputeAndCollectZeroRefKeys([attachmentId]);
    }
  });
  tx();

  if (keysToPurge.length > 0) {
    await purgePhysicalStorageKeys(keysToPurge);
  }

  return { detached, purgedPhysical: keysToPurge.length > 0 };
}

export async function deleteDraftAttachment(
  attachmentId: number,
  requesterId: number,
  isAdmin = false
): Promise<{ deleted: boolean; reason?: string }> {
  let keysToPurge: string[] = [];
  let deleted = false;
  let reason: string | undefined;

  const tx = db.transaction(() => {
    const row = db
      .prepare('SELECT id, storage_key, uploaded_by, ref_count FROM shared_attachments WHERE id = ?')
      .get(attachmentId) as { id: number; storage_key: string; uploaded_by: number | null; ref_count: number } | undefined;
    if (!row) {
      reason = 'NOT_FOUND';
      return;
    }
    if (!isAdmin && Number(row.uploaded_by) !== requesterId) {
      reason = 'FORBIDDEN';
      return;
    }
    const actualRefs = Number(
      (db.prepare('SELECT COUNT(*) as c FROM shared_attachment_refs WHERE attachment_id = ?').get(attachmentId) as { c: number } | undefined)?.c || 0
    );
    if (actualRefs > 0) {
      reason = 'IN_USE';
      return;
    }
    db.prepare('DELETE FROM shared_attachments WHERE id = ?').run(attachmentId);
    keysToPurge.push(row.storage_key);
    deleted = true;
  });
  tx();

  if (keysToPurge.length > 0) {
    await purgePhysicalStorageKeys(keysToPurge);
  }

  return { deleted, reason };
}

export async function cleanupAttachmentsForEntities(
  targets: Array<{ entityType: AttachmentEntityType; entityIds: number[] }>
): Promise<number> {
  const validTargets = targets
    .map((t) => ({
      entityType: t.entityType,
      entityIds: Array.from(new Set(t.entityIds.filter((id) => Number.isInteger(id) && id > 0))),
    }))
    .filter((t) => t.entityIds.length > 0);

  if (validTargets.length === 0) return 0;

  let keysToPurge: string[] = [];

  const tx = db.transaction(() => {
    const affectedAttIds = new Set<number>();

    for (const target of validTargets) {
      const placeholders = target.entityIds.map(() => '?').join(',');
      const rows = db
        .prepare(`
          SELECT DISTINCT attachment_id FROM shared_attachment_refs
          WHERE entity_type = ? AND entity_id IN (${placeholders})
        `)
        .all(target.entityType, ...target.entityIds) as Array<{ attachment_id: number }>;

      for (const r of rows) {
        affectedAttIds.add(Number(r.attachment_id));
      }

      db.prepare(`
        DELETE FROM shared_attachment_refs
        WHERE entity_type = ? AND entity_id IN (${placeholders})
      `).run(target.entityType, ...target.entityIds);
    }

    if (affectedAttIds.size > 0) {
      keysToPurge = recomputeAndCollectZeroRefKeys(Array.from(affectedAttIds));
    }
  });
  tx();

  if (keysToPurge.length > 0) {
    await purgePhysicalStorageKeys(keysToPurge);
  }

  return keysToPurge.length;
}

export function collectSpaceAttachmentTargets(
  spaceId: number
): Array<{ entityType: AttachmentEntityType; entityIds: number[] }> {
  const eventIds = (
    db.prepare('SELECT id FROM calendar_events WHERE space_id = ?').all(spaceId) as Array<{ id: number }>
  ).map((r) => Number(r.id));

  let eventCommentIds: number[] = [];
  let subEventIds: number[] = [];
  if (eventIds.length > 0) {
    const ph = eventIds.map(() => '?').join(',');
    eventCommentIds = (
      db
        .prepare(`SELECT id FROM calendar_event_comments WHERE event_id IN (${ph})`)
        .all(...eventIds) as Array<{ id: number }>
    ).map((r) => Number(r.id));
    subEventIds = (
      db
        .prepare(`SELECT id FROM calendar_sub_events WHERE event_id IN (${ph})`)
        .all(...eventIds) as Array<{ id: number }>
    ).map((r) => Number(r.id));
  }

  const thoughtIds = (
    db.prepare('SELECT id FROM shared_thoughts WHERE space_id = ?').all(spaceId) as Array<{ id: number }>
  ).map((r) => Number(r.id));

  let thoughtCommentIds: number[] = [];
  if (thoughtIds.length > 0) {
    const ph = thoughtIds.map(() => '?').join(',');
    thoughtCommentIds = (
      db
        .prepare(`SELECT id FROM thought_comments WHERE thought_id IN (${ph})`)
        .all(...thoughtIds) as Array<{ id: number }>
    ).map((r) => Number(r.id));
  }

  return [
    { entityType: 'EVENT', entityIds: eventIds },
    { entityType: 'EVENT_COMMENT', entityIds: eventCommentIds },
    { entityType: 'EVENT_SUB_EVENT', entityIds: subEventIds },
    { entityType: 'THOUGHT', entityIds: thoughtIds },
    { entityType: 'THOUGHT_COMMENT', entityIds: thoughtCommentIds },
  ];
}

export function collectIdeaSubtreeIds(rootIdeaId: number): number[] {
  const rows = db
    .prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT id FROM journal_ideas WHERE id = ?
        UNION ALL
        SELECT i.id FROM journal_ideas i
        INNER JOIN subtree s ON i.parent_idea_id = s.id
      )
      SELECT id FROM subtree
    `)
    .all(rootIdeaId) as Array<{ id: number }>;
  return rows.map((r) => Number(r.id));
}

export function collectProjectAttachmentTargets(
  projectId: number,
  linkedSpaceId?: number | null
): Array<{ entityType: AttachmentEntityType; entityIds: number[] }> {
  const entryIds = (
    db.prepare('SELECT id FROM journal_entries WHERE project_id = ?').all(projectId) as Array<{ id: number }>
  ).map((r) => Number(r.id));

  const ideaIds = (
    db.prepare('SELECT id FROM journal_ideas WHERE project_id = ?').all(projectId) as Array<{ id: number }>
  ).map((r) => Number(r.id));

  const targets: Array<{ entityType: AttachmentEntityType; entityIds: number[] }> = [
    { entityType: 'PROJECT', entityIds: [projectId] },
    { entityType: 'ENTRY', entityIds: entryIds },
    { entityType: 'IDEA', entityIds: ideaIds },
  ];

  if (linkedSpaceId && Number.isInteger(linkedSpaceId) && linkedSpaceId > 0) {
    targets.push(...collectSpaceAttachmentTargets(linkedSpaceId));
  }

  return targets;
}

export async function cleanupOrphanDraftAttachments(): Promise<number> {
  try {
    const staleRows = db
      .prepare(`
        SELECT a.id, a.storage_key
        FROM shared_attachments a
        LEFT JOIN shared_attachment_refs r ON r.attachment_id = a.id
        WHERE r.id IS NULL AND a.created_at < datetime('now', '-24 hours')
      `)
      .all() as Array<{ id: number; storage_key: string }>;

    if (staleRows.length === 0) return 0;

    const delStmt = db.prepare('DELETE FROM shared_attachments WHERE id = ?');
    const tx = db.transaction(() => {
      for (const row of staleRows) {
        delStmt.run(row.id);
      }
    });
    tx();

    await purgePhysicalStorageKeys(staleRows.map((r) => r.storage_key));
    console.log(`🧹 [SharedAttachments] Cleaned up ${staleRows.length} orphan draft attachment(s).`);
    return staleRows.length;
  } catch (err: any) {
    console.warn('[SharedAttachments] Orphan cleanup warning:', err?.message || err);
    return 0;
  }
}

export function buildAttachmentPushSummary(attachments: SharedAttachmentDto[]): {
  ko: string;
  ja: string;
  en: string;
} {
  const imageCount = attachments.filter((a) => a.is_image).length;
  const fileCount = attachments.length - imageCount;

  if (imageCount > 0 && fileCount > 0) {
    return {
      ko: `사진 ${imageCount}장 · 파일 ${fileCount}개 첨부`,
      ja: `写真${imageCount}枚・ファイル${fileCount}件を添付`,
      en: `${imageCount} ${imageCount === 1 ? 'photo' : 'photos'} · ${fileCount} ${fileCount === 1 ? 'file' : 'files'} attached`,
    };
  }
  if (imageCount > 0) {
    return {
      ko: imageCount === 1 ? '사진 1장을 보냈습니다' : `사진 ${imageCount}장을 보냈습니다`,
      ja: `写真${imageCount}枚を送信しました`,
      en: imageCount === 1 ? 'Sent 1 photo' : `Sent ${imageCount} photos`,
    };
  }
  if (fileCount > 0) {
    const firstName = attachments[0]?.original_name || '';
    const shortName = firstName.length > 28 ? `${firstName.slice(0, 28)}…` : firstName;
    return {
      ko: fileCount === 1 ? `파일 첨부: ${shortName}` : `파일 ${fileCount}개 첨부 (${shortName} 외)`,
      ja: fileCount === 1 ? `ファイル添付: ${shortName}` : `ファイル${fileCount}件添付 (${shortName} ほか)`,
      en: fileCount === 1 ? `Attached file: ${shortName}` : `Attached ${fileCount} files (${shortName} +${fileCount - 1})`,
    };
  }
  return {
    ko: '첨부파일',
    ja: '添付ファイル',
    en: 'Attachment',
  };
}
