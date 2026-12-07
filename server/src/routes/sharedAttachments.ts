import express, { Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { db } from '../db/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { streamFromStorageWithLocalCache } from '../services/firebaseStorage.js';
import {
  AttachmentEntityType,
  VALID_ATTACHMENT_ENTITY_TYPES,
  SHARED_ATTACHMENT_MAX_BYTES,
  SHARED_ATTACHMENT_MAX_TOTAL_BYTES,
  SHARED_ATTACHMENT_MAX_FILES_PER_UPLOAD,
  saveUploadedAttachment,
  deleteDraftAttachment,
  linkAttachmentsToEntity,
  propagateAddedAttachmentsToCluster,
  detachAttachmentFromEntity,
  sanitizeAttachmentIds,
  getAttachmentsForEntity,
} from '../services/sharedAttachments.js';
import { broadcastSpaceUpdate } from '../utils/spaceRealtime.js';
import { broadcastLinkedSpaceForProjectId } from '../utils/projectCalendarSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsRoot = path.resolve(__dirname, '../../uploads');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: SHARED_ATTACHMENT_MAX_BYTES,
    files: SHARED_ATTACHMENT_MAX_FILES_PER_UPLOAD,
  },
});

function checkEntityPermission(
  entityType: AttachmentEntityType,
  entityId: number,
  user: { id: number; role: string }
): { allowed: boolean; spaceId?: number; projectId?: number; status?: number; error?: string } {
  const isAdmin = user.role === 'ADMIN';

  const checkSpaceMember = (spaceId: number): boolean => {
    if (isAdmin) return true;
    const row = db
      .prepare('SELECT role FROM collab_space_members WHERE space_id = ? AND user_id = ?')
      .get(spaceId, user.id);
    return Boolean(row);
  };

  const checkProjectMember = (projectId: number): boolean => {
    const project = db
      .prepare('SELECT id, created_by FROM journal_projects WHERE id = ?')
      .get(projectId) as { id: number; created_by: number } | undefined;
    if (!project) return false;
    if (isAdmin || Number(project.created_by) === user.id) return true;
    const m = db
      .prepare('SELECT id FROM journal_project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, user.id);
    return Boolean(m);
  };

  if (entityType === 'EVENT') {
    const ev = db.prepare('SELECT id, space_id FROM calendar_events WHERE id = ?').get(entityId) as any;
    if (!ev) return { allowed: false, status: 404, error: '일정을 찾을 수 없습니다.' };
    const sid = Number(ev.space_id);
    if (!checkSpaceMember(sid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    return { allowed: true, spaceId: sid };
  }

  if (entityType === 'EVENT_SUB_EVENT') {
    const se = db
      .prepare(`
        SELECT se.id, e.space_id
        FROM calendar_sub_events se
        INNER JOIN calendar_events e ON e.id = se.event_id
        WHERE se.id = ?
      `)
      .get(entityId) as any;
    if (!se) return { allowed: false, status: 404, error: '소일정을 찾을 수 없습니다.' };
    const sid = Number(se.space_id);
    if (!checkSpaceMember(sid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    return { allowed: true, spaceId: sid };
  }

  if (entityType === 'EVENT_COMMENT') {
    const cm = db
      .prepare(`
        SELECT c.id, c.author_id, e.space_id
        FROM calendar_event_comments c
        INNER JOIN calendar_events e ON e.id = c.event_id
        WHERE c.id = ?
      `)
      .get(entityId) as any;
    if (!cm) return { allowed: false, status: 404, error: '댓글을 찾을 수 없습니다.' };
    const sid = Number(cm.space_id);
    if (!checkSpaceMember(sid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    if (!isAdmin && Number(cm.author_id) !== user.id) {
      const m = db
        .prepare('SELECT role FROM collab_space_members WHERE space_id = ? AND user_id = ?')
        .get(sid, user.id) as { role: string } | undefined;
      if (m?.role !== 'OWNER') {
        return { allowed: false, status: 403, error: '작성자 또는 스페이스 관리자만 삭제할 수 있습니다.' };
      }
    }
    return { allowed: true, spaceId: sid };
  }

  if (entityType === 'THOUGHT') {
    const th = db.prepare('SELECT id, space_id FROM shared_thoughts WHERE id = ?').get(entityId) as any;
    if (!th) return { allowed: false, status: 404, error: '메모를 찾을 수 없습니다.' };
    const sid = Number(th.space_id);
    if (!checkSpaceMember(sid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    return { allowed: true, spaceId: sid };
  }

  if (entityType === 'THOUGHT_COMMENT') {
    const cm = db
      .prepare(`
        SELECT c.id, c.author_id, t.space_id
        FROM thought_comments c
        INNER JOIN shared_thoughts t ON t.id = c.thought_id
        WHERE c.id = ?
      `)
      .get(entityId) as any;
    if (!cm) return { allowed: false, status: 404, error: '댓글을 찾을 수 없습니다.' };
    const sid = Number(cm.space_id);
    if (!checkSpaceMember(sid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    if (!isAdmin && Number(cm.author_id) !== user.id) {
      const m = db
        .prepare('SELECT role FROM collab_space_members WHERE space_id = ? AND user_id = ?')
        .get(sid, user.id) as { role: string } | undefined;
      if (m?.role !== 'OWNER') {
        return { allowed: false, status: 403, error: '작성자 또는 스페이스 관리자만 삭제할 수 있습니다.' };
      }
    }
    return { allowed: true, spaceId: sid };
  }

  if (entityType === 'PROJECT') {
    const pr = db.prepare('SELECT id FROM journal_projects WHERE id = ?').get(entityId) as any;
    if (!pr) return { allowed: false, status: 404, error: '프로젝트를 찾을 수 없습니다.' };
    if (!checkProjectMember(entityId)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    return { allowed: true, projectId: entityId };
  }

  if (entityType === 'IDEA') {
    const idea = db.prepare('SELECT id, project_id FROM journal_ideas WHERE id = ?').get(entityId) as any;
    if (!idea) return { allowed: false, status: 404, error: '아이디어를 찾을 수 없습니다.' };
    const pid = Number(idea.project_id);
    if (!checkProjectMember(pid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    return { allowed: true, projectId: pid };
  }

  if (entityType === 'ENTRY') {
    const entry = db.prepare('SELECT id, project_id FROM journal_entries WHERE id = ?').get(entityId) as any;
    if (!entry) return { allowed: false, status: 404, error: '기록을 찾을 수 없습니다.' };
    const pid = Number(entry.project_id);
    if (!checkProjectMember(pid)) return { allowed: false, status: 403, error: '접근 권한이 없습니다.' };
    return { allowed: true, projectId: pid };
  }

  return { allowed: false, status: 400, error: '지원하지 않는 대상 유형입니다.' };
}

router.get('/:id/download', async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: '잘못된 첨부파일 ID입니다.' });
    }

    const row = db
      .prepare('SELECT storage_key, original_name, mime_type, file_size FROM shared_attachments WHERE id = ?')
      .get(id) as
      | { storage_key: string; original_name: string; mime_type: string; file_size: number }
      | undefined;

    if (!row) {
      return res.status(404).json({ error: '첨부파일을 찾을 수 없습니다.' });
    }

    const cleanKey = String(row.storage_key || '').replace(/^\/+/, '');
    if (!cleanKey || cleanKey.includes('..')) {
      return res.status(400).json({ error: '잘못된 파일 경로입니다.' });
    }

    const originalName = String(row.original_name || 'download');
    const asciiFallback = originalName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'download';
    const encodedUtf8 = encodeURIComponent(originalName);
    const isInline = req.query.inline === '1';
    const disposition = `${isInline ? 'inline' : 'attachment'}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`;

    const localFilePath = path.resolve(uploadsRoot, cleanKey);
    if (localFilePath.startsWith(uploadsRoot) && fs.existsSync(localFilePath) && fs.statSync(localFilePath).isFile()) {
      const stat = fs.statSync(localFilePath);
      res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
      res.setHeader('Content-Disposition', disposition);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Length', String(stat.size));
      return fs.createReadStream(localFilePath).pipe(res);
    }

    const streamed = await streamFromStorageWithLocalCache(cleanKey, localFilePath, res, {
      contentType: row.mime_type || 'application/octet-stream',
      cacheControl: 'private, max-age=3600',
      contentDisposition: disposition,
    });
    if (!streamed && !res.headersSent) {
      return res.status(404).json({ error: '파일을 찾을 수 없습니다.' });
    }
  } catch (err: any) {
    console.error('[SharedAttachments] Download error:', err?.message || err);
    if (!res.headersSent) {
      res.status(500).json({ error: '파일 다운로드 중 오류가 발생했습니다.' });
    }
  }
});

router.post('/upload', authenticateToken, (req: Request, res: Response) => {
  upload.array('files', SHARED_ATTACHMENT_MAX_FILES_PER_UPLOAD)(req, res, async (multerErr: any) => {
    if (multerErr) {
      if (multerErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          error: '파일당 최대 50MB까지 업로드할 수 있습니다.',
          code: 'FILE_TOO_LARGE',
        });
      }
      if (multerErr.code === 'LIMIT_FILE_COUNT' || multerErr.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({
          error: '한 번에 최대 30개까지 첨부할 수 있습니다.',
          code: 'TOO_MANY_FILES',
        });
      }
      return res.status(400).json({ error: multerErr.message || '파일 업로드 오류' });
    }

    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ error: '업로드할 파일을 선택해주세요.' });
      }
      if (files.length > SHARED_ATTACHMENT_MAX_FILES_PER_UPLOAD) {
        return res.status(400).json({
          error: '한 번에 최대 30개까지 첨부할 수 있습니다.',
          code: 'TOO_MANY_FILES',
        });
      }

      const totalBytes = files.reduce((sum, f) => sum + Number(f.size || 0), 0);
      if (totalBytes > SHARED_ATTACHMENT_MAX_TOTAL_BYTES) {
        return res.status(400).json({
          error: '총 첨부 용량은 최대 100MB까지 업로드할 수 있습니다.',
          code: 'TOTAL_TOO_LARGE',
        });
      }

      const uploaded = [];
      for (const f of files) {
        const dto = await saveUploadedAttachment(
          {
            originalname: f.originalname,
            mimetype: f.mimetype,
            size: f.size,
            buffer: f.buffer,
          },
          req.user!.id
        );
        uploaded.push(dto);
      }

      return res.status(201).json({ attachments: uploaded });
    } catch (err: any) {
      if (err?.code === 'VIDEO_NOT_ALLOWED') {
        return res.status(400).json({
          error: '동영상 파일은 업로드할 수 없습니다. 사진 또는 일반 문서만 첨부해주세요.',
          code: 'VIDEO_NOT_ALLOWED',
        });
      }
      if (err?.code === 'FILE_TOO_LARGE') {
        return res.status(400).json({
          error: '파일당 최대 50MB까지 업로드할 수 있습니다.',
          code: 'FILE_TOO_LARGE',
        });
      }
      console.error('[SharedAttachments] Upload error:', err);
      return res.status(500).json({ error: '파일 업로드 중 오류가 발생했습니다.' });
    }
  });
});

router.delete('/draft/:id', authenticateToken, async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: '잘못된 첨부파일 ID입니다.' });
    }
    const result = await deleteDraftAttachment(id, req.user!.id, req.user!.role === 'ADMIN');
    if (!result.deleted && result.reason === 'FORBIDDEN') {
      return res.status(403).json({ error: '삭제 권한이 없습니다.' });
    }
    return res.json({ ok: true, deleted: result.deleted, reason: result.reason });
  } catch (err) {
    console.error('[SharedAttachments] Delete draft error:', err);
    return res.status(500).json({ error: '첨부파일 삭제 중 오류가 발생했습니다.' });
  }
});

router.post('/entity/:entityType/:entityId', authenticateToken, (req: Request, res: Response) => {
  try {
    const entityType = String(req.params.entityType || '').toUpperCase() as AttachmentEntityType;
    const entityId = Number(req.params.entityId);
    if (!VALID_ATTACHMENT_ENTITY_TYPES.has(entityType) || !Number.isInteger(entityId) || entityId <= 0) {
      return res.status(400).json({ error: '잘못된 대상입니다.' });
    }

    const perm = checkEntityPermission(entityType, entityId, req.user!);
    if (!perm.allowed) {
      return res.status(perm.status || 403).json({ error: perm.error || '접근 권한이 없습니다.' });
    }

    const attachmentIds = sanitizeAttachmentIds(req.body?.attachment_ids);
    if (attachmentIds.length === 0) {
      return res.status(400).json({ error: '추가할 첨부파일이 없습니다.' });
    }

    const attachments = linkAttachmentsToEntity(entityType, entityId, attachmentIds, req.user!.id);
    propagateAddedAttachmentsToCluster(entityType, entityId, attachmentIds, req.user!.id);

    if (perm.spaceId) {
      broadcastSpaceUpdate(perm.spaceId, 'ATTACHMENT_UPDATED', { entityType, entityId, actorId: req.user!.id });
    }
    if (perm.projectId && (entityType === 'PROJECT' || entityType === 'ENTRY')) {
      broadcastLinkedSpaceForProjectId(perm.projectId, { entityType, entityId, actorId: req.user!.id });
    }

    return res.json({ attachments });
  } catch (err) {
    console.error('[SharedAttachments] Entity attach error:', err);
    return res.status(500).json({ error: '첨부파일 연결 중 오류가 발생했습니다.' });
  }
});

router.delete(
  '/entity/:entityType/:entityId/:attachmentId',
  authenticateToken,
  async (req: Request, res: Response) => {
    try {
      const entityType = String(req.params.entityType || '').toUpperCase() as AttachmentEntityType;
      const entityId = Number(req.params.entityId);
      const attachmentId = Number(req.params.attachmentId);

      if (
        !VALID_ATTACHMENT_ENTITY_TYPES.has(entityType) ||
        !Number.isInteger(entityId) ||
        entityId <= 0 ||
        !Number.isInteger(attachmentId) ||
        attachmentId <= 0
      ) {
        return res.status(400).json({ error: '잘못된 요청 파라미터입니다.' });
      }

      const perm = checkEntityPermission(entityType, entityId, req.user!);
      if (!perm.allowed) {
        return res.status(perm.status || 403).json({ error: perm.error || '접근 권한이 없습니다.' });
      }

      const result = await detachAttachmentFromEntity(entityType, entityId, attachmentId);
      const remaining = getAttachmentsForEntity(entityType, entityId);

      if (perm.spaceId) {
        broadcastSpaceUpdate(perm.spaceId, 'ATTACHMENT_UPDATED', { entityType, entityId, actorId: req.user!.id });
      }
      if (perm.projectId && (entityType === 'PROJECT' || entityType === 'ENTRY')) {
        broadcastLinkedSpaceForProjectId(perm.projectId, { entityType, entityId, actorId: req.user!.id });
      }

      return res.json({
        ok: true,
        detached: result.detached,
        purged_physical: result.purgedPhysical,
        attachments: remaining,
      });
    } catch (err) {
      console.error('[SharedAttachments] Entity detach error:', err);
      return res.status(500).json({ error: '첨부파일 삭제 중 오류가 발생했습니다.' });
    }
  }
);

export default router;
