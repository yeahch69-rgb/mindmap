import { api, resolveServerUrl } from '../api/client';
import { prepareUploadFiles } from './imageResize';

export type AttachmentEntityType =
  | 'EVENT'
  | 'EVENT_COMMENT'
  | 'THOUGHT'
  | 'THOUGHT_COMMENT'
  | 'PROJECT'
  | 'IDEA'
  | 'ENTRY';

export interface SharedAttachment {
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

export const SHARED_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024; // 20MB
export const SHARED_ATTACHMENT_MAX_FILES = 10;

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

export const SHARED_ATTACHMENT_ACCEPT =
  'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar,.7z,.hwp,.hwpx,.md,.json,.rtf';

export function isVideoFileClient(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('video/')) return true;
  const idx = file.name.lastIndexOf('.');
  if (idx >= 0) {
    const ext = file.name.slice(idx).toLowerCase();
    if (VIDEO_EXTENSIONS.has(ext)) return true;
  }
  return false;
}

export function formatAttachmentSize(bytes: number): string {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

export function getAttachmentPreviewUrl(att: SharedAttachment): string {
  return resolveServerUrl(att.url);
}

export function getAttachmentDownloadUrl(att: SharedAttachment): string {
  return resolveServerUrl(att.download_url || att.url);
}

export interface UploadValidationResult {
  validFiles: File[];
  errorKey?: 'VIDEO_NOT_ALLOWED' | 'FILE_TOO_LARGE' | 'TOO_MANY_FILES';
  errorFileName?: string;
}

export function validateAttachmentSelection(
  incomingFiles: File[],
  existingCount = 0
): UploadValidationResult {
  if (incomingFiles.length === 0) return { validFiles: [] };

  if (existingCount + incomingFiles.length > SHARED_ATTACHMENT_MAX_FILES) {
    return { validFiles: [], errorKey: 'TOO_MANY_FILES' };
  }

  for (const file of incomingFiles) {
    if (isVideoFileClient(file)) {
      return { validFiles: [], errorKey: 'VIDEO_NOT_ALLOWED', errorFileName: file.name };
    }
    if (file.size > SHARED_ATTACHMENT_MAX_BYTES) {
      return { validFiles: [], errorKey: 'FILE_TOO_LARGE', errorFileName: file.name };
    }
  }

  return { validFiles: incomingFiles };
}

export async function uploadSharedAttachments(rawFiles: File[]): Promise<SharedAttachment[]> {
  if (rawFiles.length === 0) return [];
  const prepared = await prepareUploadFiles(rawFiles, {
    maxDimension: 2048,
    sizeThresholdBytes: 2 * 1024 * 1024,
    quality: 0.88,
  });

  const formData = new FormData();
  for (const file of prepared) {
    formData.append('files', file, file.name);
  }

  const res = await api.upload<{ attachments: SharedAttachment[] }>(
    '/shared-attachments/upload',
    formData
  );
  return Array.isArray(res?.attachments) ? res.attachments : [];
}

export async function deleteDraftSharedAttachment(attachmentId: number): Promise<void> {
  try {
    await api.delete(`/shared-attachments/draft/${attachmentId}`);
  } catch {
    // ignore cleanup failure
  }
}

export async function attachSharedFilesToEntity(
  entityType: AttachmentEntityType,
  entityId: number,
  attachmentIds: number[]
): Promise<SharedAttachment[]> {
  const res = await api.post<{ attachments: SharedAttachment[] }>(
    `/shared-attachments/entity/${entityType}/${entityId}`,
    { attachment_ids: attachmentIds }
  );
  return Array.isArray(res?.attachments) ? res.attachments : [];
}

export async function detachSharedAttachmentFromEntity(
  entityType: AttachmentEntityType,
  entityId: number,
  attachmentId: number
): Promise<SharedAttachment[]> {
  const res = await api.delete<{ attachments: SharedAttachment[] }>(
    `/shared-attachments/entity/${entityType}/${entityId}/${attachmentId}`
  );
  return Array.isArray(res?.attachments) ? res.attachments : [];
}
