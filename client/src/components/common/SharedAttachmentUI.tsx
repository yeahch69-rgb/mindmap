import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { getStoredToken } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { useModalBackHandler } from '../../utils/modalHistory';
import { downloadNativeFile, isNativeAndroidApp } from '../../utils/nativeBridge';
import {
  formatAttachmentSize,
  getAttachmentDownloadUrl,
  getAttachmentPreviewUrl,
  SHARED_ATTACHMENT_ACCEPT,
  SHARED_ATTACHMENT_MAX_FILES,
  SharedAttachment,
  uploadSharedAttachments,
  validateAttachmentSelection,
} from '../../utils/sharedAttachments';

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function DocumentTypeIcon({ name, className = 'w-4 h-4' }: { name: string; className?: string }) {
  const ext = getFileExtension(name);
  if (['xls', 'xlsx', 'csv'].includes(ext)) {
    return <FileSpreadsheet className={`${className} text-emerald-600`} />;
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
    return <FileArchive className={`${className} text-amber-600`} />;
  }
  if (ext === 'pdf') {
    return <FileText className={`${className} text-rose-600`} />;
  }
  return <FileText className={`${className} text-sky-600`} />;
}

interface AttachmentLightboxProps {
  images: SharedAttachment[];
  activeIndex: number;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

export const AttachmentLightbox: React.FC<AttachmentLightboxProps> = ({
  images,
  activeIndex,
  onChangeIndex,
  onClose,
}) => {
  const { L } = useLanguage();
  const isOpen = images.length > 0 && activeIndex >= 0 && activeIndex < images.length;
  useModalBackHandler(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // modal-escape-ignore: Image preview lightbox viewer
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        onChangeIndex((activeIndex - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        onChangeIndex((activeIndex + 1) % images.length);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, activeIndex, images.length, onChangeIndex, onClose]);

  if (!isOpen) return null;
  const current = images[activeIndex];
  const previewUrl = getAttachmentPreviewUrl(current);
  const downloadUrl = getAttachmentDownloadUrl(current);

  const node = (
    <div
      className="fixed inset-0 z-[10050] bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-6"
      /* modal-backdrop-ignore: Image preview lightbox viewer */
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl flex items-center justify-between gap-2 pb-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-xs sm:text-sm font-medium truncate" title={current.original_name}>
            {current.original_name}
          </span>
          <span className="text-[11px] text-white/60 shrink-0">
            {formatAttachmentSize(current.file_size)}
          </span>
          {images.length > 1 && (
            <span className="px-2 py-0.5 rounded-full bg-white/15 text-[11px] font-semibold shrink-0">
              {activeIndex + 1} / {images.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <a
            href={downloadUrl}
            download={current.original_name}
            onClick={(e) => {
              if (isNativeAndroidApp()) {
                e.preventDefault();
                void downloadNativeFile(
                  downloadUrl,
                  current.original_name,
                  current.mime_type,
                  getStoredToken()
                );
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-medium text-white transition-colors"
            title={L('다운로드', 'ダウンロード', 'Download')}
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">{L('다운로드', 'ダウンロード', 'Download')}</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors"
            title={L('닫기', '閉じる', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        className="relative flex-1 w-full max-w-5xl flex items-center justify-center min-h-0"
        onClick={(e) => e.stopPropagation()}
      >
        {images.length > 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex((activeIndex - 1 + images.length) % images.length)}
            aria-label={L('이전 사진', '前の写真', 'Previous photo')}
            className="absolute left-1 sm:left-3 z-10 p-2 sm:p-2.5 rounded-full bg-black/55 hover:bg-black/80 text-white transition-colors"
            title={L('이전 사진', '前の写真', 'Previous photo')}
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
        )}

        <img
          src={previewUrl}
          alt={current.original_name}
          className="max-w-full max-h-[82vh] object-contain rounded-lg shadow-2xl select-none"
        />

        {images.length > 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex((activeIndex + 1) % images.length)}
            aria-label={L('다음 사진', '次の写真', 'Next photo')}
            className="absolute right-1 sm:right-3 z-10 p-2 sm:p-2.5 rounded-full bg-black/55 hover:bg-black/80 text-white transition-colors"
            title={L('다음 사진', '次の写真', 'Next photo')}
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : node;
};

interface AttachmentGalleryProps {
  attachments?: SharedAttachment[] | null;
  compact?: boolean;
  canDelete?: boolean;
  confirmDelete?: boolean;
  onDelete?: (att: SharedAttachment) => void | Promise<void>;
  className?: string;
}

export const AttachmentGallery: React.FC<AttachmentGalleryProps> = ({
  attachments,
  compact = false,
  canDelete = false,
  confirmDelete = true,
  onDelete,
  className = '',
}) => {
  const { L } = useLanguage();
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<SharedAttachment | null>(null);

  const list = Array.isArray(attachments) ? attachments : [];
  if (list.length === 0) return null;

  const images = list.filter((a) => a.is_image);
  const files = list.filter((a) => !a.is_image);

  const executeDelete = async (att: SharedAttachment) => {
    if (!onDelete || deletingId !== null) return;
    setConfirmTarget(null);
    setDeletingId(att.id);
    try {
      await onDelete(att);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteClick = (e: React.MouseEvent, att: SharedAttachment) => {
    e.stopPropagation();
    if (!onDelete || deletingId !== null) return;
    if (confirmDelete) {
      setConfirmTarget(att);
      return;
    }
    void executeDelete(att);
  };

  return (
    <div className={`space-y-2 ${className}`}>
      {images.length > 0 && (
        <div
          className={
            compact
              ? 'flex flex-wrap gap-1.5'
              : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2'
          }
        >
          {images.map((img, idx) => (
            <div
              key={img.id}
              role="button"
              tabIndex={0}
              aria-label={L(`${img.original_name} 확대 보기`, `${img.original_name}を拡大`, `Preview ${img.original_name}`)}
              className={`group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100 cursor-pointer ${
                compact ? 'w-20 h-20 sm:w-24 sm:h-24' : 'aspect-[4/3]'
              }`}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx(idx);
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  setLightboxIdx(idx);
                }
              }}
            >
              <img
                src={getAttachmentPreviewUrl(img)}
                alt={img.original_name}
                width={compact ? 96 : 320}
                height={compact ? 96 : 240}
                loading="lazy"
                className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                <ZoomIn className="w-5 h-5 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" aria-hidden="true" />
              </div>
              {canDelete && onDelete && (
                <button
                  type="button"
                  onClick={(e) => handleDeleteClick(e, img)}
                  disabled={deletingId === img.id}
                  aria-label={L('첨부 삭제', '添付を削除', 'Remove attachment')}
                  className="absolute top-1 right-1 p-1 rounded-full bg-black/65 hover:bg-rose-600 text-white transition-colors"
                  title={L('첨부 삭제', '添付を削除', 'Remove attachment')}
                >
                  {deletingId === img.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <X className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {files.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {files.map((file) => (
            <div
              key={file.id}
              className={`flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/90 hover:bg-slate-100/80 transition-colors ${
                compact ? 'px-2 py-1.5' : 'px-3 py-2'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="min-w-0 flex items-center gap-2">
                <DocumentTypeIcon name={file.original_name} className={compact ? 'w-3.5 h-3.5 shrink-0' : 'w-4 h-4 shrink-0'} />
                <div className="min-w-0">
                  <p
                    className={`font-medium text-slate-800 truncate ${compact ? 'text-[11px]' : 'text-xs'}`}
                    title={file.original_name}
                  >
                    {file.original_name}
                  </p>
                  <p className="text-[10px] text-slate-400">{formatAttachmentSize(file.file_size)}</p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <a
                  href={getAttachmentDownloadUrl(file)}
                  download={file.original_name}
                  onClick={(e) => {
                    if (isNativeAndroidApp()) {
                      e.preventDefault();
                      void downloadNativeFile(
                        getAttachmentDownloadUrl(file),
                        file.original_name,
                        file.mime_type,
                        getStoredToken()
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 hover:text-emerald-700 text-[11px] font-medium transition-colors"
                  title={L('다운로드', 'ダウンロード', 'Download')}
                >
                  <Download className="w-3.5 h-3.5" />
                  {!compact && <span>{L('다운로드', 'ダウンロード', 'Download')}</span>}
                </a>
                {canDelete && onDelete && (
                  <button
                    type="button"
                    onClick={(e) => handleDeleteClick(e, file)}
                    disabled={deletingId === file.id}
                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    title={L('첨부 삭제', '添付を削除', 'Remove attachment')}
                  >
                    {deletingId === file.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[10060] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div
              className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-4 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-sm font-bold text-slate-900">
                {L('첨부파일 삭제', '添付ファイルの削除', 'Delete Attachment')}
              </div>
              <p className="text-xs text-slate-600 break-words leading-relaxed">
                {L(
                  `'${confirmTarget.original_name}' 첨부파일을 삭제하시겠습니까?`,
                  `「${confirmTarget.original_name}」の添付ファイルを削除しますか？`,
                  `Delete attachment '${confirmTarget.original_name}'?`
                )}
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmTarget(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  {L('취소', 'キャンセル', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => void executeDelete(confirmTarget)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white"
                >
                  {L('삭제', '削除', 'Delete')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {lightboxIdx !== null && (
        <AttachmentLightbox
          images={images}
          activeIndex={lightboxIdx}
          onChangeIndex={setLightboxIdx}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </div>
  );
};

interface AttachmentPickerProps {
  attachments: SharedAttachment[];
  onChange: (next: SharedAttachment[]) => void;
  onRemoveAttachment?: (att: SharedAttachment) => void | Promise<void>;
  onUploadComplete?: (uploaded: SharedAttachment[]) => void | Promise<void>;
  compact?: boolean;
  buttonOnly?: boolean;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export const AttachmentPicker: React.FC<AttachmentPickerProps> = ({
  attachments,
  onChange,
  onRemoveAttachment,
  onUploadComplete,
  compact = false,
  buttonOnly = false,
  disabled = false,
  label,
  className = '',
}) => {
  const { L } = useLanguage();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const isNativeAndroid = isNativeAndroidApp();
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const existingTotalBytes = attachments.reduce((sum, item) => sum + Number(item.file_size || 0), 0);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    setErrorMsg('');
    if (rawFiles.length === 0) return;

    const validation = validateAttachmentSelection(rawFiles, attachments.length, existingTotalBytes);
    if (validation.errorKey === 'TOO_MANY_FILES') {
      setErrorMsg(
        L(
          `최대 ${SHARED_ATTACHMENT_MAX_FILES}개까지 첨부할 수 있습니다.`,
          `最大${SHARED_ATTACHMENT_MAX_FILES}件まで添付できます。`,
          `You can attach up to ${SHARED_ATTACHMENT_MAX_FILES} files.`
        )
      );
      return;
    }
    if (validation.errorKey === 'VIDEO_NOT_ALLOWED') {
      setErrorMsg(
        L(
          '동영상 파일은 업로드할 수 없습니다. 사진 또는 일반 문서만 첨부해 주세요.',
          '動画ファイルはアップロードできません。写真または一般書類のみ添付してください。',
          'Video files are not supported. Please attach photos or documents only.'
        )
      );
      return;
    }
    if (validation.errorKey === 'FILE_TOO_LARGE') {
      setErrorMsg(
        L(
          `파일당 최대 50MB까지 업로드할 수 있습니다. (${validation.errorFileName || ''})`,
          `1ファイルあたり最大50MBまでアップロードできます。（${validation.errorFileName || ''}）`,
          `Each file must be 50MB or smaller. (${validation.errorFileName || ''})`
        )
      );
      return;
    }
    if (validation.errorKey === 'TOTAL_TOO_LARGE') {
      setErrorMsg(
        L(
          '총 첨부 용량은 최대 100MB까지 업로드할 수 있습니다.',
          '合計添付サイズは最大100MBまでアップロードできます。',
          'Total attachment size must be 100MB or smaller.'
        )
      );
      return;
    }

    setUploading(true);
    setUploadProgress({ done: 0, total: validation.validFiles.length });
    try {
      const uploaded = await uploadSharedAttachments(validation.validFiles, {
        existingTotalBytes,
        onProgress: (done, total) => setUploadProgress({ done, total }),
      });
      if (uploaded.length > 0) {
        onChange([...attachments, ...uploaded]);
        if (onUploadComplete) {
          await onUploadComplete(uploaded);
        }
      }
    } catch (err: any) {
      if (err?.code === 'TOTAL_TOO_LARGE') {
        setErrorMsg(
          L(
            '총 첨부 용량은 최대 100MB까지 업로드할 수 있습니다.',
            '合計添付サイズは最大100MBまでアップロードできます。',
            'Total attachment size must be 100MB or smaller.'
          )
        );
      } else {
        setErrorMsg(
          err?.message ||
            L(
              '파일 업로드 중 오류가 발생했습니다.',
              'ファイルのアップロード中にエラーが発生しました。',
              'Failed to upload files.'
            )
        );
      }
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const handleRemove = async (att: SharedAttachment) => {
    onChange(attachments.filter((item) => item.id !== att.id));
    if (onRemoveAttachment) {
      await onRemoveAttachment(att);
    }
  };

  return (
    <div className={className}>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={SHARED_ATTACHMENT_ACCEPT}
        onChange={(e) => void handleFileSelect(e)}
        className="hidden"
        disabled={disabled || uploading}
      />

      {isNativeAndroid && (
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => void handleFileSelect(e)}
          className="hidden"
          disabled={disabled || uploading}
        />
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || uploading || attachments.length >= SHARED_ATTACHMENT_MAX_FILES}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 transition-colors disabled:opacity-50 ${
            compact ? 'px-2 py-1 text-[11px] font-medium' : 'px-2.5 py-1.5 text-xs font-medium'
          }`}
          title={L(
            '사진·파일 첨부 (총 100MB, 파일당 50MB, 최대 30개)',
            '写真・ファイル添付（合計100MB・1件50MB・最大30件）',
            'Attach photos/files (100MB total, 50MB max each, up to 30)'
          )}
        >
          {uploading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
          ) : (
            <Paperclip className="w-3.5 h-3.5" />
          )}
          <span>
            {uploading
              ? uploadProgress && uploadProgress.total > 1
                ? L(
                    `업로드 중 (${uploadProgress.done}/${uploadProgress.total})`,
                    `アップロード中 (${uploadProgress.done}/${uploadProgress.total})`,
                    `Uploading (${uploadProgress.done}/${uploadProgress.total})`
                  )
                : L('업로드 중...', 'アップロード中...', 'Uploading...')
              : label || L('사진/파일 첨부', '写真・ファイル添付', 'Attach files')}
          </span>
        </button>

        {isNativeAndroid && (
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={disabled || uploading || attachments.length >= SHARED_ATTACHMENT_MAX_FILES}
            className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 transition-colors disabled:opacity-50 ${
              compact ? 'px-2 py-1 text-[11px] font-medium' : 'px-2.5 py-1.5 text-xs font-medium'
            }`}
            title={L('카메라로 바로 촬영', 'カメラで直接撮影', 'Take photo with camera')}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{L('카메라', 'カメラ', 'Camera')}</span>
          </button>
        )}

        {!buttonOnly && !compact && (
          <span className="text-[11px] text-slate-400">
            {L(
              '총 100MB · 파일당 50MB · 최대 30개 (동영상 제외)',
              '合計100MB・50MB/件・最大30件（動画除く）',
              '100MB total · 50MB each · up to 30 files (no videos)'
            )}
          </span>
        )}
      </div>

      {errorMsg && (
        <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-rose-500 hover:text-rose-700">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {!buttonOnly && attachments.length > 0 && (
        <AttachmentGallery
          attachments={attachments}
          compact={compact}
          canDelete
          confirmDelete={false}
          onDelete={handleRemove}
          className="mt-2"
        />
      )}
    </div>
  );
};

export const AttachmentCountBadge: React.FC<{
  attachments?: SharedAttachment[] | null;
  className?: string;
}> = ({ attachments, className = '' }) => {
  const list = Array.isArray(attachments) ? attachments : [];
  if (list.length === 0) return null;
  const imgCount = list.filter((a) => a.is_image).length;
  const fileCount = list.length - imgCount;

  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-medium ${className}`}
    >
      {imgCount > 0 && (
        <span className="inline-flex items-center gap-0.5">
          <ImageIcon className="w-3 h-3 text-emerald-600" />
          {imgCount}
        </span>
      )}
      {fileCount > 0 && (
        <span className="inline-flex items-center gap-0.5">
          <Paperclip className="w-3 h-3 text-sky-600" />
          {fileCount}
        </span>
      )}
    </span>
  );
};
